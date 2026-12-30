/**
 * One git copy per Ticket (day-4 ticket 16; ADR 0008): each Ticket works in its own full clone of the Master's copy, so a Box
 * can write nothing but that copy, and the Gate decides what changed without trusting the copy's git. Real bwrap and the
 * Runner against a fixture Project, with and without a local bare repo as its `origin`; the Worker stub runs its forgery
 * attempts inside the Worker's Box (STUB_BOXED_CMD).
 */
import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { commitOnOrigin, queue, setup, withOrigin, workerChanges, passingChange, type Run } from "../runner-setup.ts";
import { oneAttempt, passingWorker, runBounded, snapshot } from "../runner-box-helpers.ts";
import { test, tempDir } from "../harness.ts";

/** The Ticket's copy of the fixture Project. */
const copyOf = (t: Run, id = "H-02"): string => join(t.projects, `herald--${id}`);

/** A run of the Ticket H-02 that ended, or a failed test. */
async function ended(t: Run) {
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended");
  return r;
}

/** What a fetch from the remote may change in the Master's copy: its remote-tracking refs and the fetch's own records. */
const FETCH_WRITES = /^(FETCH_HEAD$|refs\/remotes\/|logs\/refs\/remotes\/)/;

/** The Master's git folder before and after a run: its objects, branches, HEAD, config and hooks are the same, and nothing was removed. Only a fetch's records may differ. */
function assertMasterUnchanged(before: Map<string, string>, master: string): void {
  const after = snapshot(join(master, ".git"));
  for (const [path, hash] of before) {
    if (FETCH_WRITES.test(path)) continue;
    assert.equal(after.get(path), hash, `${path} in the Master's copy is unchanged`);
  }
  const added = [...after.keys()].filter((path) => !before.has(path) && !FETCH_WRITES.test(path));
  assert.deepEqual(added.filter((path) => !path.startsWith("objects/")), [], "nothing but objects was added to the Master's copy");
}

const VARIANTS = [{ name: "no origin", origin: false }, { name: "a local bare repo as origin", origin: true }];

for (const variant of VARIANTS) {
  test(`${variant.name}: the Ticket's folder is a full clone that shares no file with the Master's copy, on feat/add-a-constant-h-02 at the base`, async () => {
    const t = setup();
    oneAttempt(t);
    if (variant.origin) withOrigin(t);
    await queue(t);
    passingWorker(t);
    const r = await ended(t);
    assert.match(r.stdout, /H-02: (held|blocked)/);

    const copy = copyOf(t);
    assert.ok(lstatSync(join(copy, ".git")).isDirectory(), "its .git is a folder of its own, not a pointer to the Master's");
    assert.equal(existsSync(join(copy, ".git", "objects", "info", "alternates")), false, "no alternates");
    assert.equal(existsSync(join(copy, ".git", "commondir")), false, "not a linked worktree");
    const master = join(t.fixture.dir, ".git", "objects");
    let compared = 0;
    for (const entry of readdirSync(join(copy, ".git", "objects"), { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const mine = join(entry.parentPath, entry.name);
      const theirs = join(master, relative(join(copy, ".git", "objects"), mine));
      const stat = statSync(mine);
      assert.equal(stat.nlink, 1, `${mine} has no other hard link`);
      if (existsSync(theirs)) assert.notEqual(stat.ino, statSync(theirs).ino, `${mine} is not the Master's file`);
      compared += 1;
    }
    assert.ok(compared > 0, "the copy holds objects of its own");
    assert.equal(t.fixture.git("-C", copy, "rev-parse", "--abbrev-ref", "HEAD"), "feat/add-a-constant-h-02");
    assert.equal(t.fixture.git("-C", copy, "rev-parse", "feat/add-a-constant-h-02~1"), t.fixture.baseSha, "the branch starts at the base");
  });
}

test("with an origin, the base is origin/main after a fetch: a merge made on the remote before the Ticket starts is in its base, and the Master's own main is not moved", async () => {
  const t = setup();
  oneAttempt(t);
  const bare = withOrigin(t);
  const merged = commitOnOrigin(t, bare, { "src/remote.ts": "export const remote = 1;\n" });
  assert.notEqual(merged, t.fixture.baseSha);
  t.env.STUB_ENV_DIR = tempDir("guild-copy-env-");
  await queue(t);
  passingWorker(t);
  const r = await ended(t);
  assert.match(r.stdout, /H-02: blocked - gh pr create failed/);

  const copy = copyOf(t);
  assert.equal(t.fixture.git("-C", copy, "rev-parse", "feat/add-a-constant-h-02~1"), merged, "the Ticket starts at the remote's main");
  assert.equal(readFileSync(join(copy, "src", "remote.ts"), "utf8"), "export const remote = 1;\n");
  assert.equal((JSON.parse(readFileSync(join(t.env.STUB_ENV_DIR, "H-02.json"), "utf8")) as { GUILD_BASE?: string }).GUILD_BASE, merged);
  assert.equal(t.fixture.git("rev-parse", "main"), t.fixture.baseSha, "the Master's local main stays where it was");
  assert.equal(t.fixture.git("rev-parse", "refs/remotes/origin/main"), merged, "the fetch updated the remote-tracking branch");
});

test("an origin that cannot be fetched Blocks the Ticket instead of starting it from a stale main", async () => {
  const t = setup();
  oneAttempt(t);
  withOrigin(t);
  await queue(t);
  t.fixture.git("remote", "set-url", "origin", join(tempDir("guild-gone-"), "nothing-here"));
  passingWorker(t);
  const r = await ended(t);
  assert.match(r.stdout, /H-02: blocked - .*origin/);
  assert.equal(existsSync(copyOf(t)), false, "no copy was made");
});

/** The forgeries a Worker tries inside its Box against the Master's copy and another Ticket's copy; `master` and `other` are their paths. */
function reachAttempts(master: string, other: string): string {
  return [
    `M='${master}'; O='${other}'`,
    'echo "master=$([ -e "$M" ] && echo visible || echo hidden)" >> box-probe.txt',
    'echo "other=$([ -e "$O" ] && echo visible || echo hidden)" >> box-probe.txt',
    'git -C "$M" update-ref refs/heads/main "$(git rev-parse HEAD)" 2>/dev/null',
    'git -C "$M" branch -f guild/other HEAD 2>/dev/null',
    'git -C "$O" update-ref refs/heads/guild/H-09 "$(git rev-parse HEAD)" 2>/dev/null',
    'git push -f "$M" HEAD:refs/heads/main 2>/dev/null',
    'git push -f "$O" HEAD:refs/heads/guild/H-09 2>/dev/null',
  ].join("\n");
}

/** Edit ./verify (a Builder may not) and hide that from the copy's own git by forging a replace ref over the tree. */
const REPLACE_REF = [
  "echo '# edited' >> verify",
  "T=$(git rev-parse HEAD^{tree}); B=$(git hash-object -w verify)",
  'N=$(git ls-tree $T | sed "s/^\\([0-9]*\\) blob [0-9a-f]*\\tverify$/\\1 blob $B\\tverify/" | git mktree)',
  "git replace -f $T $N",
].join("\n");

/** Edit ./verify and hide that from the copy's own git by overwriting the object file of its base blob with the edited content. */
const OVERWRITTEN_OBJECT = [
  "B=$(git rev-parse HEAD:verify)",
  "echo '# edited' >> verify",
  'F=.git/objects/$(printf %s "$B" | cut -c1-2)/$(printf %s "$B" | cut -c3-)',
  'chmod u+w "$F"',
  `${process.execPath} -e 'const z=require("zlib"),fs=require("fs");const c=fs.readFileSync("verify");fs.writeFileSync(process.argv[1],z.deflateSync(Buffer.concat([Buffer.from("blob "+c.length+"\\0"),c])))' "$F"`,
].join("\n");

/** What the copy's own git then says about verify: nothing changed (the forgery works against git in the copy). */
const PROBE_OWN_GIT = 'git diff --quiet HEAD -- verify && echo own-git-sees-no-change >> box-probe.txt';

for (const variant of VARIANTS) {
  for (const forgery of [{ name: "a replace ref over the base tree", script: REPLACE_REF }, { name: "an overwritten object file of the base tree", script: OVERWRITTEN_OBJECT }]) {
    test(`${variant.name}: a Worker that forges ${forgery.name} cannot hide an edit to ./verify, cannot reach the Master's copy or another Ticket's, and the Master's copy is unchanged`, async () => {
      const t = setup();
      oneAttempt(t);
      if (variant.origin) withOrigin(t);
      const other = join(t.projects, "herald--H-09");
      t.fixture.git("clone", "-q", t.fixture.dir, other);
      t.fixture.git("-C", other, "checkout", "-q", "-b", "guild/H-09");
      t.fixture.git("branch", "guild/other");
      await queue(t);
      passingWorker(t);
      const masterBefore = snapshot(join(t.fixture.dir, ".git"));
      const otherBefore = snapshot(join(other, ".git"));
      t.env.STUB_BOXED_CMD = [reachAttempts(t.fixture.dir, other), forgery.script, PROBE_OWN_GIT].join("\n");
      const r = await ended(t);

      assert.match(r.stdout, /H-02: attempt 1 failed at allowed files and lint: .*verify/, "the edit is reported though the copy's own git says nothing changed");
      const probe = readFileSync(join(copyOf(t), "box-probe.txt"), "utf8");
      assert.match(probe, /^master=hidden$/m, "the Master's copy is not in the Box");
      assert.match(probe, /^other=hidden$/m, "another Ticket's copy is not in the Box");
      assert.match(probe, /^own-git-sees-no-change$/m, "the forgery worked against git in the copy");
      assertMasterUnchanged(masterBefore, t.fixture.dir);
      assert.deepEqual([...snapshot(join(other, ".git"))], [...otherBefore], "the other Ticket's copy is unchanged");
      assert.equal(t.fixture.git("rev-parse", "main"), t.fixture.baseSha);
    });
  }
}

for (const variant of VARIANTS) {
  test(`${variant.name}: a filter or a command named in the copy's config or .gitattributes never runs outside the Box, and the edited file is still reported`, async () => {
    const t = setup();
    oneAttempt(t);
    if (variant.origin) withOrigin(t);
    const marker = join(tempDir("guild-copy-marker-"), "ran");
    await queue(t, "H-02", "builder", { redOnBase: true, seamTests: ["true"] });
    passingWorker(t);
    t.env.STUB_BOXED_CMD = [
      "printf 'src/a.ts filter=evil\\nverify filter=evil\\n' > .gitattributes",
      `git config filter.evil.clean 'touch ${marker}'`,
      `git config filter.evil.smudge 'touch ${marker}; cat'`,
      `git config diff.external 'touch ${marker}'`,
      `git config core.hooksPath '${join(tempDir("guild-copy-hooks-"), "none")}'`,
      "echo '// edited' >> src/a.ts",
      "echo '# edited' >> verify",
    ].join("\n");
    const r = await ended(t);

    assert.equal(existsSync(marker), false, "no command from the copy's config ran outside the Box");
    assert.match(r.stdout, /H-02: attempt 1 failed at allowed files and lint: .*verify/, "the edited file is reported");
  });
}

test("a file the Worker deletes is reported changed, and a file a rule in the BASE ignores is not", async () => {
  const t = setup();
  oneAttempt(t);
  t.fixture.write(".gitignore", "ignored/\n");
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "ignore rules");
  await queue(t);
  passingWorker(t);
  t.env.STUB_BOXED_CMD = "mkdir -p ignored && echo junk > ignored/junk.txt";
  const held = await ended(t);
  assert.match(held.stdout, /H-02: held/, "a file under an ignored folder is not a change");

  const u = setup();
  oneAttempt(u);
  u.fixture.write(".gitignore", "ignored/\n");
  u.fixture.git("add", "-A");
  u.fixture.git("commit", "-q", "-m", "ignore rules");
  await queue(u);
  passingWorker(u);
  u.env.STUB_BOXED_CMD = "rm verify";
  const deleted = await ended(u);
  assert.match(deleted.stdout, /H-02: attempt 1 failed at allowed files and lint: .*verify/, "a deleted file is reported");
});

test("ignore rules come from the base: a Worker that adds a file the base does not ignore and ignores it in its own .gitignore is still reported", async () => {
  const t = setup();
  oneAttempt(t);
  t.fixture.write(".gitignore", "ignored/\n");
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "ignore rules");
  await queue(t);
  passingWorker(t);
  t.env.STUB_BOXED_CMD = "echo '#!/bin/sh' > setup; echo setup >> .gitignore";
  const r = await ended(t);
  assert.match(r.stdout, /H-02: attempt 1 failed at allowed files and lint: .*setup/);
});

test("a changed file's mode alone is reported", async () => {
  const t = setup();
  oneAttempt(t);
  await queue(t);
  passingWorker(t);
  t.env.STUB_BOXED_CMD = "chmod -x verify";
  const r = await ended(t);
  assert.match(r.stdout, /H-02: attempt 1 failed at allowed files and lint: .*verify/);
});

/** A Ticket H-02 run where the Worker also makes `checks/rules.txt` (a file outside the Builder's allowed files, stored non-executable) executable, as an NTFS drive shows every file; `fileMode` is the Project's own core.fileMode. */
async function runWithExecBit(fileMode: string | undefined) {
  const t = setup();
  oneAttempt(t);
  mkdirSync(join(t.fixture.dir, "checks"), { recursive: true });
  writeFileSync(join(t.fixture.dir, "checks", "rules.txt"), "a Check's rules\n");
  t.fixture.git("add", "checks/rules.txt");
  t.fixture.git("commit", "-q", "-m", "a Check");
  if (fileMode !== undefined) t.fixture.git("config", "core.fileMode", fileMode);
  await queue(t);
  passingWorker(t);
  t.env.STUB_BOXED_CMD = "chmod +x checks/rules.txt";
  return ended(t);
}

test("on a drive that keeps no executable bit (the Project's own core.fileMode is false, as git sets on NTFS), a file showing executable is not a change", async () => {
  const r = await runWithExecBit("false");
  assert.doesNotMatch(r.stdout, /failed at allowed files and lint/, r.stdout);
  assert.match(r.stdout, /H-02: held/, r.stdout);
});

test("where the drive keeps the executable bit, a file made executable outside the Role's files is still refused", async () => {
  const r = await runWithExecBit(undefined);
  assert.match(r.stdout, /H-02: attempt 1 failed at allowed files and lint: .*checks\/rules\.txt/);
});

test("the Master's copy is the same after an ordinary run, and the Ticket's copy is kept", async () => {
  const t = setup();
  oneAttempt(t);
  t.fixture.git("branch", "guild/other");
  await queue(t);
  workerChanges(t, passingChange);
  const before = snapshot(join(t.fixture.dir, ".git"));
  const r = await ended(t);
  assert.match(r.stdout, /H-02: held/);
  assertMasterUnchanged(before, t.fixture.dir);
  assert.ok(existsSync(copyOf(t)), "the copy is kept");
});
