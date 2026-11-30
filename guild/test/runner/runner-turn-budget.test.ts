import { test } from "../harness.ts";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { outcomes, passingChange, queue, runner, setup, smallBudget, workerChanges } from "../runner-setup.ts";

test("a Worker over the hard stop whose files fail the Gate on the last Attempt is Blocked too big, and its turns go to the outcome", async () => {
  const t = setup();
  await queue(t);
  smallBudget(t.env, 1);
  t.fixture.setVerifierExits(1);
  t.env.STUB_TOOL_CALLS = "7";

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: attempt 1 of 1/);
  assert.doesNotMatch(r.stdout, /attempt 2 of/);
  assert.match(r.stdout, /H-02: blocked - too big, split it: the Worker hit the 5-turn hard stop/);
  assert.equal(existsSync(join(t.state, "runs", "H-02", "attempt-2")), false, "no second Attempt");

  const lines = outcomes(t);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].state, "blocked");
  assert.equal(lines[0].attempts, 1);
  assert.equal(lines[0].turns, 7, "every tool call counted, the denied ones too");
  assert.deepEqual(lines[0].verifierExits, [1], "the Gate ran on what the Worker left");
});

test("a Ticket under the budget is held, and its turns are in the outcome", async () => {
  const t = setup();
  await queue(t);
  smallBudget(t.env);
  t.env.STUB_TOOL_CALLS = "3";
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held - Reviewed; the Project has no origin remote, so no PR is opened/);

  const lines = outcomes(t);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].state, "held");
  assert.equal(lines[0].turns, 3);
});
