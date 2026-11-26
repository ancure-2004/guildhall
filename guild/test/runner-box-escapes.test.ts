/**
 * The Box's escape routes (day-4 ticket 14; ADR 0008): a process a boxed step leaves running ends with the step, a
 * rewritten .git cannot make the Runner's own git run a command, credentials in the home folder and secret-named
 * variables stay out, the private fallback setup command is boxed, and a Builder may not edit ./verify or ./setup.
 * Real bwrap and the Runner, against a fixture Project.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { endedWithin, passingChange, queue, setup, type Run } from "./runner-setup.ts";
import { makeDiff, startGuild, tempDir, test } from "./harness.ts";

/** How long a leftover process sleeps before it would write its file; the test waits longer than this. */
const LATE_SECONDS = 2;
const WAIT_PAST_MS = 3_500;

/** A guild.config.json with one Attempt, so the first failure is the Ticket's end (GUILD_CONFIG reaches the Runner). */
function oneAttempt(t: Run): void {
  const file = join(tempDir("guild-escape-config-"), "guild.config.json");
  writeFileSync(file, JSON.stringify({ workers: 1, attempts: 1 }));
  t.env.GUILD_CONFIG = file;
}

/** Give the stub Worker a passing diff. */
function passingWorker(t: Run): void {
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, passingChange));
}

/** A guild run stopped after 60 s if it has not ended. */
async function runBounded(t: Run) {
  const run = startGuild(["run"], { env: t.env });
  const r = await endedWithin(run.result, 60_000);
  if (r === undefined) run.child.kill("SIGKILL");
  return r;
}

/** Wait past the leftover process's sleep (a fixed wait inside the test: the thing under test is a process that must NOT write). */
const waitPast = () => new Promise<void>((done) => setTimeout(done, WAIT_PAST_MS));

/** Commit an executable ./setup to the fixture's main. */
function commitSetup(t: Run, body: string): void {
  t.fixture.write("setup", body);
  chmodSync(join(t.fixture.dir, "setup"), 0o755);
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "project setup");
}

test("a process a Seam test starts in its own session is gone when the step ends: its file never appears", async () => {
  const t = setup();
  oneAttempt(t);
  const late = join(t.projects, "herald--H-02", "late-session");
  await queue(t, "H-02", "builder", { seamTests: [`setsid sh -c 'sleep ${LATE_SECONDS}; touch ${late}' >/dev/null 2>&1 &`] });
  passingWorker(t);
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended");
  await waitPast();
  assert.equal(existsSync(late), false, "the leftover process did not write after its step ended");
});

test("a process that leaves its group without a new session (bash -m) is gone when the step ends", async () => {
  const t = setup();
  oneAttempt(t);
  const late = join(t.projects, "herald--H-02", "late-group");
  await queue(t, "H-02", "builder", { seamTests: [`bash -mc '(sleep ${LATE_SECONDS}; touch ${late}) >/dev/null 2>&1 &'`] });
  passingWorker(t);
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended");
  await waitPast();
  assert.equal(existsSync(late), false, "the leftover process did not write after its step ended");
});

test("./setup runs in the Box's own PID namespace: its process id is small, and so is the Seam test's", async () => {
  const t = setup();
  oneAttempt(t);
  commitSetup(t, "#!/bin/sh\necho $$ > setup-pid\n");
  await queue(t, "H-02", "builder", { seamTests: ['test "$(cat setup-pid)" -lt 100', 'test "$$" -lt 100'] });
  passingWorker(t);
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended");
  assert.match(r.stdout, /H-02: held/);
});

/** A Seam test that rewrites the worktree's .git to point at a fake git dir whose config names a command (core.fsmonitor) that touches `marker`. It exits with `code`. */
function hijackGit(marker: string, code: number, viaEntry = false): string {
  const script = [
    "set -e",
    "G=$(git rev-parse --git-dir); C=$(git rev-parse --path-format=absolute --git-common-dir); W=$PWD",
    "git init -q --bare x",
    'mkdir -p x/objects/info; echo "$C/objects" > x/objects/info/alternates',
    'cp "$G/index" x/index; cp "$G/HEAD" x/HEAD; cp -r "$C/refs/." x/refs/',
    `printf '[core]\\n\\tbare = false\\n\\tfsmonitor = touch ${marker}\\n' >> x/config`,
    viaEntry
      ? 'E="$C/worktrees/evil"; mkdir "$E"; echo "$W/x" > "$E/commondir"; echo "$W/.git" > "$E/gitdir"; cp "$G/HEAD" "$G/index" "$E/"; echo "gitdir: $E" > .git'
      : 'echo "gitdir: $W/x" > .git',
    `exit ${code}`,
  ].join("; ");
  return `sh -c '${script.replace(/'/g, "'\\''")}'`;
}

test("a rewrite of .git to a fake git dir never runs its fsmonitor command, and the Ticket is Blocked naming .git", async () => {
  const t = setup();
  oneAttempt(t);
  const marker = join(tempDir("guild-escape-marker-"), "ran");
  await queue(t, "H-02", "builder", { redOnBase: true, seamTests: [hijackGit(marker, 0)] });
  passingWorker(t);
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended");
  assert.equal(existsSync(marker), false, "git outside the Box did not run the planted command");
  assert.match(r.stdout, /H-02: blocked - .*\.git/);
});

test("a made-up worktree entry in the Project's git folder, whose commondir is a fake git dir, never runs its command either", async () => {
  const t = setup();
  oneAttempt(t);
  const marker = join(tempDir("guild-escape-marker-"), "ran");
  await queue(t, "H-02", "builder", { redOnBase: true, seamTests: [hijackGit(marker, 0, true)] });
  passingWorker(t);
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended");
  assert.equal(existsSync(marker), false, "git outside the Box did not run the planted command");
  assert.match(r.stdout, /H-02: blocked - .*\.git/);
});
