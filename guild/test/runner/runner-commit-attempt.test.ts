/**
 * After a Worker hit the hard stop and the Gate failed what it left, the next Attempt is a short commit Attempt (F2): the Worker is
 * told only to commit and finish, with a small budget. The Runner never runs git in the copy, so what the Worker is told is the lever.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test, tempDir } from "../harness.ts";
import { outcomes, passingChange, queue, runner, setup, smallBudget, workerChanges } from "../runner-setup.ts";

/** The env the stub Adapter recorded for H-02's Attempt n. */
function envOfAttempt(dir: string, n: number): Record<string, string | undefined> {
  return JSON.parse(readFileSync(join(dir, `H-02.attempt-${n}.json`), "utf8")) as Record<string, string | undefined>;
}

test("a hard-stopped Attempt is followed by a commit Attempt with 15 turns before the Gate judges, and the Runner says so", async () => {
  const t = setup();
  await queue(t);
  smallBudget(t.env);
  t.env.STUB_TOOL_CALLS = "7";
  t.env.STUB_ENV_DIR = tempDir("guild-stub-env-");
  workerChanges(t, passingChange);
  t.fixture.setVerifierExits(0);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.match(/H-02: Verifier exit/g)?.length, 1, "the Gate did not judge the hard-stopped Attempt itself");
  assert.equal(outcomes(t)[0].attempts, 2);
  assert.match(r.stdout, /H-02: attempt 2 of 3 is a commit Attempt \(15 turns\) after the hard stop/);
  const [first, second] = [envOfAttempt(t.env.STUB_ENV_DIR, 1), envOfAttempt(t.env.STUB_ENV_DIR, 2)];
  assert.equal(first.GUILD_COMMIT_ATTEMPT, undefined);
  assert.equal(first.GUILD_TURN_STOP, "5");
  assert.equal(second.GUILD_COMMIT_ATTEMPT, "1");
  assert.equal(second.GUILD_TURN_STOP, "15");
  assert.match(r.stdout, /H-02: held - /);
});

test("a commit Attempt that hits its own stop is not followed by another, and an Attempt with no hard stop is no commit Attempt", async () => {
  const t = setup();
  await queue(t);
  smallBudget(t.env);
  t.env.STUB_TOOL_CALLS = "20";
  t.env.STUB_ENV_DIR = tempDir("guild-stub-env-");
  t.fixture.setVerifierExits(1);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual([1, 2, 3].map((n) => envOfAttempt(t.env.STUB_ENV_DIR, n).GUILD_COMMIT_ATTEMPT), [undefined, "1", undefined]);
  assert.equal(outcomes(t)[0].state, "blocked");

  const u = setup();
  await queue(u);
  smallBudget(u.env);
  u.env.STUB_TOOL_CALLS = "2";
  u.env.STUB_ENV_DIR = tempDir("guild-stub-env-");
  u.fixture.setVerifierExits(1, 0);
  const q = await runner(u);
  assert.doesNotMatch(q.stdout, /commit Attempt/);
  assert.equal(envOfAttempt(u.env.STUB_ENV_DIR, 2).GUILD_COMMIT_ATTEMPT, undefined);
});
