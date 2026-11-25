import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeDiff, tempDir } from "./harness.ts";
import { outcomes, queue, runner, setup, type Run } from "./runner-setup.ts";

/** The Seam test command every case uses: passes only when the app file says "fixed". */
const CHECK_CMD = "sh tests/check.sh";

/** The check file that passes only when src/app.txt says "fixed", and says why it failed. */
const CHECK = 'grep -qx fixed src/app.txt || { echo "src/app.txt says $(cat src/app.txt), not fixed"; exit 1; }\n';

/** A check file that always passes, on the base and on the branch. */
const ALWAYS_PASS = "exit 0\n";

/** The fixture's base commit: src/app.txt says "old", so CHECK fails on the base. */
function appOnBase(t: Run): void {
  t.fixture.write("src/app.txt", "old\n");
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "app is old");
}

/** Attempt n's canned change for the stub Adapter: the files it writes, committed on the branch. */
function attemptChanges(t: Run, n: number, files: Record<string, string>, id = "H-02"): void {
  writeFileSync(join(t.diffs, `${id}.attempt-${n}.diff`), makeDiff(t.fixture, files));
}

/** The Gate report a fresh Worker was given after Attempt n (copied by the stub Adapter). */
function reportOf(envDir: string, n: number): string {
  return readFileSync(join(envDir, `H-02.attempt-${n}.report.md`), "utf8");
}

/** Whether any Attempt of H-02 wrote a Verifier log: the Verifier ran. */
function verifierRan(t: Run): boolean {
  return [1, 2, 3].some((n) => existsSync(join(t.evidence, "H-02", `attempt-${n}`, "verify.log")));
}

/** The fixture's worktrees, one line each (git worktree list). */
function worktreeLines(t: Run): string[] {
  return t.fixture.git("worktree", "list").split("\n");
}

test("a failing Seam test on the branch ends each Attempt, and the Verifier never runs", async () => {
  const t = setup();
  appOnBase(t);
  await queue(t, "H-02", "builder", { seamTests: [CHECK_CMD] });
  attemptChanges(t, 1, { "tests/check.sh": CHECK });
  t.fixture.setVerifierExits(0);
  const envDir = tempDir("guild-envs-");
  t.env.STUB_ENV_DIR = envDir;

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: attempt 1 failed at Seam tests: sh tests\/check\.sh: exit 1/);
  assert.match(r.stdout, /H-02: blocked - 3 Attempts failed; last: Seam tests: sh tests\/check\.sh: exit 1; Evidence: /);
  assert.doesNotMatch(r.stdout, /planning mistake/);
  assert.equal(verifierRan(t), false, "the Verifier must not run after a failed Seam test");

  const report = reportOf(envDir, 2);
  assert.match(report, /Step: Seam tests/);
  assert.match(report, /src\/app\.txt says old, not fixed/);
  assert.doesNotMatch(report, /between the Seam and the screen/);
});

test("a Seam test that passes on the base ends the Attempt with the fix-the-test reason, and the Verifier never runs", async () => {
  const t = setup();
  appOnBase(t);
  await queue(t, "H-02", "builder", { redOnBase: true, seamTests: [CHECK_CMD] });
  attemptChanges(t, 1, { "tests/check.sh": ALWAYS_PASS });
  t.fixture.setVerifierExits(0);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(
    r.stdout,
    /H-02: attempt 1 failed at red-on-base: `sh tests\/check\.sh` passes on the old code, so it doesn't catch the problem; fix the test/,
  );
  assert.equal(verifierRan(t), false);
});

test("with red-on-base no, step 3 is skipped: a Seam test that also passes on the base is fine, and the Ticket is held", async () => {
  const t = setup();
  appOnBase(t);
  await queue(t, "H-02", "builder", { redOnBase: false, seamTests: [CHECK_CMD] });
  attemptChanges(t, 1, { "tests/check.sh": ALWAYS_PASS });
  t.fixture.setVerifierExits(0);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /red-on-base/);
  assert.match(r.stdout, /H-02: held - Gate passed; Reviewer and PR come on Day 4/);
  assert.equal(existsSync(join(t.state, "runs", "H-02", "attempt-1", "base-checkout")), false);
  const lines = outcomes(t);
  assert.equal(lines[0].state, "held");
  assert.deepEqual(lines[0].verifierExits, [0]);
});

test("three Attempts failing at red-on-base Block with the planning-mistake flag; each base checkout is removed and the worktree untouched", async () => {
  const t = setup();
  appOnBase(t);
  await queue(t, "H-02", "builder", { redOnBase: true, seamTests: [CHECK_CMD] });
  attemptChanges(t, 1, { "tests/check.sh": ALWAYS_PASS });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(
    r.stdout,
    /H-02: blocked - 3 Attempts failed; last: red-on-base: `sh tests\/check\.sh` passes on the old code, so it doesn't catch the problem; fix the test; Evidence: .*attempt-3; likely a planning mistake: check the Seam$/m,
  );
  const lines = outcomes(t);
  assert.equal(lines[0].state, "blocked");
  assert.equal(lines[0].attempts, 3);

  for (const n of [1, 2, 3]) {
    assert.equal(existsSync(join(t.state, "runs", "H-02", `attempt-${n}`, "base-checkout")), false, `Attempt ${n} base checkout`);
  }
  assert.deepEqual(worktreeLines(t).length, 2, worktreeLines(t).join("\n"));
  assert.ok(existsSync(join(t.projects, "herald--H-02", "tests", "check.sh")), "the Worker's worktree is kept");
});

test("happy path: a test the Worker adds fails on the base and passes on the branch, the Verifier passes, and the Ticket is held", async () => {
  const t = setup();
  appOnBase(t);
  await queue(t, "H-02", "builder", { redOnBase: true, seamTests: [CHECK_CMD] });
  attemptChanges(t, 1, { "tests/check.sh": CHECK, "src/app.txt": "fixed\n" });
  t.fixture.setVerifierExits(0);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: Verifier exit 0/);
  assert.match(r.stdout, /H-02: held - Gate passed; Reviewer and PR come on Day 4/);
  assert.ok(existsSync(join(t.evidence, "H-02", "attempt-1", "verify.log")));
  const lines = outcomes(t);
  assert.equal(lines[0].state, "held");
  assert.equal(lines[0].attempts, 1);
  assert.deepEqual(lines[0].verifierExits, [0]);

  assert.equal(existsSync(join(t.state, "runs", "H-02", "attempt-1", "base-checkout")), false);
  assert.deepEqual(worktreeLines(t).length, 2, worktreeLines(t).join("\n"));
  const status = spawnSync("git", ["-C", join(t.projects, "herald--H-02"), "status", "--porcelain"], { encoding: "utf8" });
  assert.equal(status.stdout, "", "the Worker's worktree is clean");
});

test("a Verifier failure after the Seam tests passed says the bug is between the Seam and the screen, and three of them Block with the planning flag", async () => {
  const t = setup();
  appOnBase(t);
  await queue(t, "H-02", "builder", { redOnBase: true, seamTests: [CHECK_CMD] });
  attemptChanges(t, 1, { "tests/check.sh": CHECK, "src/app.txt": "fixed\n" });
  t.fixture.setVerifierExits(1);
  const envDir = tempDir("guild-envs-");
  t.env.STUB_ENV_DIR = envDir;

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - 3 Attempts failed; last: Verifier: exit 1; Evidence: .*attempt-3; likely a planning mistake: check the Seam$/m);
  const report = reportOf(envDir, 2);
  assert.match(report, /Step: Verifier/);
  assert.match(report, /The Seam tests pass but the Verifier fails, so the bug is between the Seam and the screen\./);
});

/**
 * red-on-base copies the branch's conftest.py, pytest's shared fixtures, as it copies test files.
 * The base already says "fixed", so the Seam test passes on the old code once the fixture reaches
 * the base checkout: that is a test that doesn't catch the problem, and red-on-base must say so.
 * Without the copy, the base checkout has no fixture, the test fails for that reason, and the
 * Attempt would pass red-on-base wrongly.
 */
test("red-on-base copies conftest.py: a Seam test that passes on the old code with the branch's fixture fails the step", async () => {
  const t = setup();
  t.fixture.write("src/app.txt", "fixed\n");
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "app is already fixed");
  await queue(t, "H-02", "builder", { redOnBase: true, seamTests: [CHECK_CMD] });
  attemptChanges(t, 1, {
    "tests/check.sh": 'test "$(cat conftest.py 2>/dev/null)" = shared\n',
    "conftest.py": "shared\n",
  });
  t.fixture.setVerifierExits(0);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: attempt 1 failed at red-on-base: `sh tests\/check\.sh` passes on the old code/);
  assert.equal(verifierRan(t), false, "the Verifier must not run after red-on-base fails");
});
