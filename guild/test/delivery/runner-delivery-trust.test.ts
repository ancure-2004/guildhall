/**
 * Delivery trusts nothing of the Ticket's copy's git (day-4 ticket 10, ticket 16's rules): what is pushed is what the Gate checked,
 * and no login, hook or setting from the copy is used. A failed push or PR keeps the copy; the Runner never merges.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, tempDir } from "../harness.ts";
import { ghCalls, prCreates, remoteBranches, withDelivery } from "../delivery-setup.ts";
import { outcomes, passingChange, queue, runner, setup, today, workerChanges, type Run } from "../runner-setup.ts";

const COMMIT = "git -c user.name=x -c user.email=x@example.invalid commit -q";

/** Commit `.gitignore` (ignoring *.log) to main and origin, so a log file is ignored at the base. */
function ignoreLogs(t: Run): void {
  t.fixture.write(".gitignore", "*.log\n");
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "ignore logs");
  t.fixture.git("push", "-q", "origin", "main");
}

/** Run a script in the Worker's Box after the stub's commit. */
function boxed(t: Run, script: string): void {
  t.env.STUB_BOXED_CMD = script;
}

test("a file force-added past the base's .gitignore is refused before the push", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  ignoreLogs(t);
  await queue(t);
  workerChanges(t, passingChange);
  boxed(t, `echo secret > leaked.log && git add -f leaked.log && ${COMMIT} -m forced`);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - leaked\.log is in the branch but is not what the Gate checked/);
  assert.deepEqual(remoteBranches(t, bare), ["main"]);
  assert.equal(ghCalls(log).length, 0);
  assert.equal(existsSync(join(t.projects, "herald--H-02")), true);
});

test("a commit whose content differs from the files the Gate checked is refused", async () => {
  const t = setup();
  const { bare } = withDelivery(t);
  await queue(t);
  workerChanges(t, passingChange);
  boxed(t, `echo 'export const n = 99;' > src/new.ts && ${COMMIT} -am changed && echo 'export const n = 2;' > src/new.ts`);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - src\/new\.ts is in the branch but is not what the Gate checked/);
  assert.deepEqual(remoteBranches(t, bare), ["main"]);
});

test("a checked change left uncommitted is refused: nothing is pushed", async () => {
  const t = setup();
  const { bare } = withDelivery(t);
  await queue(t);
  workerChanges(t, passingChange);
  boxed(t, `echo 'export const m = 3;' > src/extra.ts`);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - src\/extra\.ts was changed in the copy but is not committed on the branch/);
  assert.deepEqual(remoteBranches(t, bare), ["main"]);
});

test("a hook, a login helper or a setting planted in the copy's git folder is never used by the push", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  const marker = join(tempDir("guild-trust-marker-"), "ran");
  t.env.STUB_GH_FAIL = "pr-create";
  await queue(t);
  workerChanges(t, passingChange);
  boxed(t, [
    `printf '#!/bin/sh\\ntouch ${marker}\\n' > .git/hooks/pre-push; chmod +x .git/hooks/pre-push`,
    `printf '#!/bin/sh\\ntouch ${marker}\\n' > .git/hooks/post-update; chmod +x .git/hooks/post-update`,
    `printf '[core]\\n\\thooksPath = .git/hooks\\n\\tfsmonitor = touch ${marker}\\n[credential]\\n\\thelper = !touch ${marker}\\n[remote "origin"]\\n\\turl = /nowhere\\n\\tpushurl = /nowhere\\n[uploadpack]\\n\\tpackObjectsHook = touch ${marker}\\n[pack]\\n\\twriteBitmaps = true\\n' >> .git/config`,
  ].join("; "));

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(existsSync(marker), false, "nothing planted in the copy ran");
  assert.match(r.stdout, /H-02: blocked - gh pr create failed: .*already pushed/, "the push went through; the copy is kept by the failed PR");
  assert.equal(existsSync(join(t.projects, "herald--H-02", ".git", "hooks", "pre-push")), true, "the hook was planted");
  assert.match(readFileSync(join(t.projects, "herald--H-02", ".git", "config"), "utf8"), /pushurl = \/nowhere/, "the setting was planted");
  assert.deepEqual(remoteBranches(t, bare), ["feat/add-a-constant-h-02", "main"]);
  assert.equal(prCreates(log).length, 1);
});

test("a failed push Blocks with the reason and keeps the copy; no PR is opened", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  const hook = join(bare, "hooks", "pre-receive");
  writeFileSync(hook, "#!/bin/sh\necho 'no pushes today' >&2\nexit 1\n");
  chmodSync(hook, 0o755);
  await queue(t);
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - the push failed: .*no pushes today/);
  assert.equal(existsSync(join(t.projects, "herald--H-02")), true, "the copy is kept");
  assert.equal(prCreates(log).length, 0);
  assert.equal(outcomes(t)[0].state, "blocked");
  assert.match((await today(t.env, "herald")).section, /blocked +ticket +H-02/);
});

test("a failed gh pr create Blocks with the reason and keeps the copy; the branch stays pushed", async () => {
  const t = setup();
  const { bare } = withDelivery(t);
  t.env.STUB_GH_FAIL = "pr-create";
  await queue(t);
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - gh pr create failed: .*pr create refused \(feat\/add-a-constant-h-02 is already pushed: delete that branch on the remote or open the PR by hand/);
  assert.equal(existsSync(join(t.projects, "herald--H-02")), true);
  assert.deepEqual(remoteBranches(t, bare), ["feat/add-a-constant-h-02", "main"]);
});

test("the Runner never merges: gh is never asked to, and no code in the Runner names a merge", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  await queue(t);
  workerChanges(t, passingChange);
  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready/);
  assert.deepEqual(ghCalls(log).map((c) => c.argv.slice(0, 2).join(" ")), ["pr create"]);

  const src = join(import.meta.dirname, "../../src");
  const mergers = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts") && /["'`](merge|auto-merge|--auto|--merge|--squash|--rebase)["'`]/.test(readFileSync(join(src, f), "utf8")));
  assert.deepEqual(mergers, ["delivery/gh.ts"]);
  const runnerDir = join(src, "runner");
  const runnerMergeCalls = readdirSync(runnerDir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts") && /\bghPrMerge\b/.test(readFileSync(join(runnerDir, f), "utf8")));
  assert.deepEqual(runnerMergeCalls, [], "no file under guild/src/runner/ imports or calls ghPrMerge");
  const calls = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts") && /["'`]gh["'`]\s*,\s*\[/.test(readFileSync(join(src, f), "utf8")));
  assert.deepEqual(calls.sort(), ["delivery/evidence.ts", "delivery/gh.ts", "delivery/index.ts", "delivery/issue.ts"], "gh is called from the delivery modules only");
});

test("a copy whose .git was rewritten to a fake git folder with a command in its config never runs that command outside the Box", async () => {
  const t = setup();
  withDelivery(t);
  const marker = join(tempDir("guild-bundle-marker-"), "ran");
  await queue(t);
  workerChanges(t, passingChange);
  const script = [
    "set -e",
    "G=$(git rev-parse --git-dir); C=$(git rev-parse --path-format=absolute --git-common-dir); W=$PWD",
    "git init -q --bare x",
    'mkdir -p x/objects/info; echo "$C/objects" > x/objects/info/alternates',
    'cp "$G/index" x/index; cp "$G/HEAD" x/HEAD; cp -r "$C/refs/." x/refs/',
    `printf '[core]\\n\\tbare = false\\n\\tfsmonitor = touch ${marker}\\n[uploadpack]\\n\\tpackObjectsHook = touch ${marker}\\n' >> x/config`,
    'mv .git old-git; echo "gitdir: $W/x" > .git',
  ].join("; ");
  t.env.STUB_BOXED_CMD = `sh -c '${script.replace(/'/g, "'\\''")}'`;

  await runner(t);
  assert.equal(existsSync(marker), false, "git outside the Box did not read the copy's git folder");
});
