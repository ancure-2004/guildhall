import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "./harness.ts";
import { outcomes, passingChange, queue, runner, setup, workerChanges } from "./runner-setup.ts";

/** A guild.config.json with turns warn 3 and stop 5, for the Runner and the Worker's hooks (GUILD_CONFIG reaches both). */
function smallBudget(env: Record<string, string>): void {
  const file = join(tempDir("guild-turn-config-"), "guild.config.json");
  writeFileSync(file, JSON.stringify({ turns: { warn: 3, stop: 5 } }));
  env.GUILD_CONFIG = file;
}

test("a Worker over the hard stop is Blocked too big, with no further Attempt, and its turns go to the outcome", async () => {
  const t = setup();
  await queue(t);
  smallBudget(t.env);
  t.env.STUB_TOOL_CALLS = "7";

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: attempt 1 of 3/);
  assert.doesNotMatch(r.stdout, /attempt 2 of 3/);
  assert.match(r.stdout, /H-02: blocked - too big, split it: the Worker hit the 5-turn hard stop/);
  assert.equal(existsSync(join(t.state, "runs", "H-02", "attempt-2")), false, "no second Attempt");

  const lines = outcomes(t);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].state, "blocked");
  assert.equal(lines[0].attempts, 1);
  assert.equal(lines[0].turns, 7, "every tool call counted, the denied ones too");
  assert.deepEqual(lines[0].verifierExits, []);
});

test("a Ticket under the budget is held, and its turns are in the outcome", async () => {
  const t = setup();
  await queue(t);
  smallBudget(t.env);
  t.env.STUB_TOOL_CALLS = "3";
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held - Gate passed; Reviewer and PR come on Day 4/);

  const lines = outcomes(t);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].state, "held");
  assert.equal(lines[0].turns, 3);
});
