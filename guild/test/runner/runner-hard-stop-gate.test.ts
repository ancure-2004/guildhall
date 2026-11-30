import { test } from "../harness.ts";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../harness.ts";
import { outcomes, passingChange, queue, runner, setup, smallBudget, workerChanges } from "../runner-setup.ts";

type Entry = { attempt: number; turns: number; end: string; hardStop?: boolean };

test("a last-Attempt Worker at the hard stop whose files pass the Gate goes on to be held, its Attempt recorded as hard-stopped", async () => {
  const t = setup();
  await queue(t);
  smallBudget(t.env, 1);
  t.env.STUB_TOOL_CALLS = "7";
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: Worker hit the 5-turn hard stop; running the Gate on what it left/);
  assert.match(r.stdout, /H-02: held - Reviewed/);
  assert.doesNotMatch(r.stdout, /too big/);

  const lines = outcomes(t);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].state, "held");
  assert.equal(lines[0].attempts, 1);
  const list = lines[0].perAttempt as Entry[];
  assert.equal(list[0].end, "held");
  assert.equal(list[0].hardStop, true);
  assert.equal(list[0].turns, 7);
});

test("a hard-stopped Attempt with Attempts left is followed by a commit Attempt before the Gate; the Gate then judges once, and its failure gives the next Attempt the Gate report", async () => {
  const t = setup();
  await queue(t);
  smallBudget(t.env);
  t.env.STUB_TOOL_CALLS = "7";
  t.env.STUB_ENV_DIR = tempDir("guild-stub-env-");
  workerChanges(t, passingChange);
  t.fixture.setVerifierExits(1, 0);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: Worker hit the 5-turn hard stop; a commit Attempt follows before the Gate/);
  assert.match(r.stdout, /H-02: attempt 2 of 3 is a commit Attempt/);
  assert.equal(r.stdout.match(/H-02: Verifier exit/g)?.length, 2, "one Gate run for the pair, then one for Attempt 3");
  assert.match(r.stdout, /H-02: held - /);
  const report = join(t.env.STUB_ENV_DIR, "H-02.attempt-3.report.md");
  assert.ok(existsSync(report), "Attempt 3 was given the Gate report");
  assert.match(readFileSync(report, "utf8"), /Verifier/);

  const list = outcomes(t)[0].perAttempt as Entry[];
  assert.equal(list[0].end, "hard stop");
  assert.equal(list[0].hardStop, true);
  assert.equal(list[1].end, "Verifier exit 1");
  assert.equal(list[2].end, "held");
});

test("a last Attempt that hit the hard stop and failed the Gate is Blocked too big, naming the hard stop", async () => {
  const t = setup();
  await queue(t);
  smallBudget(t.env);
  t.env.STUB_TOOL_CALLS = "7";
  workerChanges(t, passingChange);
  t.fixture.setVerifierExits(1);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - too big, split it: the Worker hit the 5-turn hard stop/);

  const lines = outcomes(t);
  assert.equal(lines[0].state, "blocked");
  assert.equal(lines[0].attempts, 3);
  assert.deepEqual((lines[0].perAttempt as Entry[]).map((e) => e.hardStop), [true, undefined, true], "Attempt 2 is the commit Attempt: 7 turns, within its 15");
});

test("a last-Attempt Gate failure without the hard stop keeps the ordinary reason", async () => {
  const t = setup();
  await queue(t);
  smallBudget(t.env);
  t.env.STUB_TOOL_CALLS = "2";
  workerChanges(t, passingChange);
  t.fixture.setVerifierExits(1);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - 3 Attempts failed; last: /);
  assert.doesNotMatch(r.stdout, /too big/);
  assert.equal((outcomes(t)[0].perAttempt as Entry[])[0].hardStop, undefined);
});
