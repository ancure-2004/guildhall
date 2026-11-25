import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeDiff, tempDir } from "./harness.ts";
import { outcomes, queue, runner, setup, today, type Run } from "./runner-setup.ts";

/** Attempt n's canned change: a file of its own, so each Attempt adds to the last one's branch. */
function attemptChanges(t: Run, n: number, id = "H-02"): void {
  writeFileSync(join(t.diffs, `${id}.attempt-${n}.diff`), makeDiff(t.fixture, { [`src/attempt-${n}.ts`]: `export const a${n} = ${n};\n` }));
}

/**
 * A change that undoes Attempt 1's eslint.config.js: the reverse of that file's addition, cut from
 * the fixture's own history, so it applies on the worktree after Attempt 1 committed the file.
 */
function undoEslintDiff(t: Run): string {
  t.fixture.write("eslint.config.js", "export default [];\n");
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "attempt 1 state");
  const attempt1 = t.fixture.git("rev-parse", "HEAD");
  const diff = t.fixture.git("diff", "--binary", attempt1, t.fixture.baseSha) + "\n";
  t.fixture.git("reset", "-q", "--hard", t.fixture.baseSha);
  return diff;
}

/** Which Attempts the stub Adapter was started for (one env file per start). */
function workersStarted(envDir: string): string[] {
  return ["attempt-1", "attempt-2", "attempt-3"].filter((n) => existsSync(join(envDir, `H-02.${n}.json`)));
}

test("exit codes 1, 1, 0: three Attempts and the Ticket is held; Attempts 2 and 3 were given the earlier failure report", async () => {
  const t = setup();
  await queue(t);
  attemptChanges(t, 1);
  attemptChanges(t, 2);
  attemptChanges(t, 3);
  t.fixture.setVerifierExits(1, 1, 0);
  const envDir = tempDir("guild-envs-");
  t.env.STUB_ENV_DIR = envDir;

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: attempt 1 of 3/);
  assert.match(r.stdout, /H-02: attempt 2 of 3/);
  assert.match(r.stdout, /H-02: attempt 3 of 3/);
  assert.match(r.stdout, /H-02: held - Gate passed; Reviewer and PR come on Day 4/);

  const lines = outcomes(t);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].state, "held");
  assert.equal(lines[0].attempts, 3);
  assert.deepEqual(lines[0].verifierExits, [1, 1, 0]);

  const first = JSON.parse(readFileSync(join(envDir, "H-02.attempt-1.json"), "utf8")) as Record<string, string>;
  assert.equal(first.GUILD_ATTEMPT, "1");
  assert.equal(first.GUILD_GATE_REPORT, undefined);

  for (const n of [2, 3]) {
    const env = JSON.parse(readFileSync(join(envDir, `H-02.attempt-${n}.json`), "utf8")) as Record<string, string>;
    assert.equal(env.GUILD_ATTEMPT, String(n));
    assert.ok(env.GUILD_GATE_REPORT?.endsWith(`runs/H-02/attempt-${n}/gate-report.md`), env.GUILD_GATE_REPORT);
    const report = readFileSync(join(envDir, `H-02.attempt-${n}.report.md`), "utf8");
    assert.match(report, /Step: Verifier/);
    assert.match(report, /Reason: exit 1/);
  }

  for (const n of [1, 2, 3]) {
    assert.ok(existsSync(join(t.evidence, "H-02", `attempt-${n}`, "verify.log")), `Evidence for Attempt ${n}`);
  }
  assert.equal(existsSync(join(t.evidence, "H-02", "verify.log")), false);
});

test("exit codes 1, 1, 1: Blocked after three, worktree kept, and the reason names the last failure", async () => {
  const t = setup();
  await queue(t);
  attemptChanges(t, 1);
  attemptChanges(t, 2);
  attemptChanges(t, 3);
  t.fixture.setVerifierExits(1);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - 3 Attempts failed; last: Verifier: exit 1; Evidence: .*H-02\/attempt-3$/m);
  assert.ok(existsSync(join(t.projects, "herald--H-02", "src/attempt-3.ts")));
  const board = await today(t.env, "herald");
  assert.match(board.section, /blocked +ticket +H-02/);
  const lines = outcomes(t);
  assert.equal(lines[0].state, "blocked");
  assert.equal(lines[0].attempts, 3);
  assert.deepEqual(lines[0].verifierExits, [1, 1, 1]);
  assert.ok(existsSync(join(t.evidence, "H-02", "attempt-3", "verify.log")));
});

test("exit codes 2, 0: one Attempt, the Verifier re-run once without a new Worker, and the Ticket is held", async () => {
  const t = setup();
  await queue(t);
  attemptChanges(t, 1);
  t.fixture.setVerifierExits(2, 0);
  const envDir = tempDir("guild-envs-");
  t.env.STUB_ENV_DIR = envDir;

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: Verifier exit 2, re-running once/);
  assert.match(r.stdout, /H-02: held - Gate passed/);
  assert.deepEqual(workersStarted(envDir), ["attempt-1"]);
  const lines = outcomes(t);
  assert.equal(lines[0].state, "held");
  assert.equal(lines[0].attempts, 1);
  assert.deepEqual(lines[0].verifierExits, [2, 0]);
  const log = readFileSync(join(t.evidence, "H-02", "attempt-1", "verify.log"), "utf8");
  assert.match(log, /Verifier run 1 \(exit 2\)/);
  assert.match(log, /Verifier run 2 \(exit 0\)/);
});

test("exit codes 2, 2: Blocked as the Verifier could not run twice, and only one Worker was ever started", async () => {
  const t = setup();
  await queue(t);
  attemptChanges(t, 1);
  t.fixture.setVerifierExits(2, 2);
  const envDir = tempDir("guild-envs-");
  t.env.STUB_ENV_DIR = envDir;

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - the Verifier could not run twice \[exit 2\]: no output/);
  assert.deepEqual(workersStarted(envDir), ["attempt-1"]);
  const lines = outcomes(t);
  assert.equal(lines[0].state, "blocked");
  assert.equal(lines[0].attempts, 1);
  assert.deepEqual(lines[0].verifierExits, [2, 2]);
  assert.equal(lines[0].reason, "the Verifier could not run twice [exit 2]: no output");
});

test("exit codes 2, 1, 0: the re-run's exit 1 is an ordinary failed Attempt, so two Attempts, and the Ticket is held", async () => {
  const t = setup();
  await queue(t);
  attemptChanges(t, 1);
  attemptChanges(t, 2);
  t.fixture.setVerifierExits(2, 1, 0);
  const envDir = tempDir("guild-envs-");
  t.env.STUB_ENV_DIR = envDir;

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: attempt 2 of 3/);
  assert.deepEqual(workersStarted(envDir), ["attempt-1", "attempt-2"]);
  const lines = outcomes(t);
  assert.equal(lines[0].state, "held");
  assert.equal(lines[0].attempts, 2);
  assert.deepEqual(lines[0].verifierExits, [2, 1, 0]);
  const report = readFileSync(join(t.state, "runs", "H-02", "attempt-2", "gate-report.md"), "utf8");
  assert.match(report, /Step: Verifier/);
});

test("a scope refusal on Attempt 1, then a clean Attempt 2 that undoes it: held after two, and the report names the refusal", async () => {
  const t = setup();
  await queue(t);
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, { "eslint.config.js": "export default [];\n" }));
  writeFileSync(join(t.diffs, "H-02.attempt-2.diff"), undoEslintDiff(t));
  const envDir = tempDir("guild-envs-");
  t.env.STUB_ENV_DIR = envDir;

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: attempt 2 of 3/);
  assert.match(r.stdout, /H-02: held - Gate passed/);
  assert.deepEqual(workersStarted(envDir), ["attempt-1", "attempt-2"]);
  const lines = outcomes(t);
  assert.equal(lines[0].state, "held");
  assert.equal(lines[0].attempts, 2);
  assert.deepEqual(lines[0].verifierExits, [0]);
  const report = readFileSync(join(envDir, "H-02.attempt-2.report.md"), "utf8");
  assert.match(report, /Step: allowed files and lint/);
  assert.match(report, /eslint\.config\.js/);
  assert.equal(existsSync(join(t.evidence, "H-02", "attempt-1")), false);
  assert.ok(existsSync(join(t.evidence, "H-02", "attempt-2", "verify.log")));
});
