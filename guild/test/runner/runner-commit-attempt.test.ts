/**
 * After a Worker hit the hard stop, the Gate judges what the copy holds right away (no extra LLM commit Attempt).
 * When the Gate passes, any uncommitted changes in the copy are committed deterministically inside the Box before
 * review and delivery. When the Gate fails, the next normal Attempt runs with the Gate report.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { withDelivery } from "../delivery-setup.ts";
import { tempDir, test } from "../harness.ts";
import { outcomes, passingChange, queue, runner, setup, smallBudget, workerChanges } from "../runner-setup.ts";

/** The env the stub Adapter recorded for H-02's Attempt n. */
function envOfAttempt(dir: string, n: number): Record<string, string | undefined> {
  return JSON.parse(readFileSync(join(dir, `H-02.attempt-${n}.json`), "utf8")) as Record<string, string | undefined>;
}

test("a hard-stopped Attempt runs the Gate immediately and deterministically commits uncommitted changes inside the Box before delivery", async () => {
  const t = setup();
  const { bare } = withDelivery(t);
  await queue(t);
  smallBudget(t.env);
  t.env.STUB_TOOL_CALLS = "7";
  t.env.STUB_ENV_DIR = tempDir("guild-stub-env-");
  workerChanges(t, passingChange);
  t.env.STUB_BOXED_CMD = "echo 'export const extra = 1;' > src/extra.ts";
  t.fixture.setVerifierExits(0);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: Worker hit the 5-turn hard stop; running the Gate on what it left/);
  assert.doesNotMatch(r.stdout, /commit Attempt/);
  assert.equal(r.stdout.match(/H-02: Verifier exit/g)?.length, 1);
  assert.equal(outcomes(t)[0].attempts, 1);
  assert.equal(outcomes(t)[0].state, "ready");
  const first = envOfAttempt(t.env.STUB_ENV_DIR, 1);
  assert.equal(first.GUILD_COMMIT_ATTEMPT, undefined);
  assert.equal(first.GUILD_TURN_STOP, "5");
  assert.equal(existsSync(join(t.env.STUB_ENV_DIR, "H-02.attempt-2.json")), false, "no extra Worker attempt");

  const log = t.fixture.git("-C", bare, "log", "-1", "--pretty=%B", "refs/heads/feat/add-a-constant-h-02");
  assert.equal(log.trim(), "Commit changes from attempt 1");
  const committed = t.fixture.git("-C", bare, "show", "refs/heads/feat/add-a-constant-h-02:src/extra.ts");
  assert.equal(committed, "export const extra = 1;");
});

test("when the Gate fails on a hard-stopped Attempt, the next normal Attempt runs with the Gate report and no commit Attempt", async () => {
  const t = setup();
  await queue(t);
  smallBudget(t.env);
  t.env.STUB_TOOL_CALLS = "7";
  t.env.STUB_ENV_DIR = tempDir("guild-stub-env-");
  workerChanges(t, passingChange);
  t.fixture.setVerifierExits(1, 0);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /commit Attempt/);
  assert.equal(outcomes(t)[0].attempts, 2);
  assert.equal(outcomes(t)[0].state, "held");
  const second = envOfAttempt(t.env.STUB_ENV_DIR, 2);
  assert.equal(second.GUILD_COMMIT_ATTEMPT, undefined);
  assert.equal(second.GUILD_TURN_STOP, "5");
  assert.ok(existsSync(join(t.env.STUB_ENV_DIR, "H-02.attempt-2.report.md")), "Attempt 2 gets the Gate report");
});
