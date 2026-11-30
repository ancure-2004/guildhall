import { test } from "../harness.ts";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeDiff } from "../harness.ts";
import { outcomes, passingChange, queue, runner, setup, smallBudget, workerChanges, type Run } from "../runner-setup.ts";

/** Attempt n's own diff for the stub Adapter: a file of its own, so each Attempt adds to the last one's branch. */
function attemptChange(t: Run, n: number): void {
  writeFileSync(join(t.diffs, `H-02.attempt-${n}.diff`), makeDiff(t.fixture, { [`src/attempt-${n}.ts`]: `export const a${n} = ${n};\n` }));
}

/** The per-Attempt entries of an outcome line, checked for their shape: number, turns, end and seconds. */
type Entry = { attempt: number; turns: number; end: string; seconds: number };

function entriesOf(line: Record<string, unknown>): Entry[] {
  const list = line.perAttempt as Entry[];
  assert.ok(Array.isArray(list), "perAttempt is a list");
  for (const e of list) {
    assert.equal(typeof e.attempt, "number");
    assert.equal(typeof e.turns, "number");
    assert.equal(typeof e.end, "string");
    assert.ok(typeof e.seconds === "number" && e.seconds >= 0, `seconds ${e.seconds}`);
  }
  return list;
}

test("three Attempts: one entry each in order, with its turns, how it ended and seconds; the turns add up to the Ticket's", async () => {
  const t = setup();
  await queue(t);
  t.env.STUB_TOOL_CALLS = "2";
  for (const n of [1, 2, 3]) attemptChange(t, n);
  t.fixture.setVerifierExits(1, 1, 0);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);

  const lines = outcomes(t);
  assert.equal(lines.length, 1);
  const list = entriesOf(lines[0]);
  assert.deepEqual(
    list.map((e) => e.attempt),
    [1, 2, 3],
    "one entry per Attempt started, in order",
  );
  assert.deepEqual(
    list.map((e) => e.turns),
    [2, 2, 2],
    "each Attempt's own tool calls",
  );
  assert.deepEqual(list.map((e) => e.end), ["Verifier exit 1", "Verifier exit 1", "held"]);
  assert.equal(
    list.reduce((sum, e) => sum + e.turns, 0),
    lines[0].turns,
    "the Attempts' turns add up to the Ticket's turns",
  );
  assert.equal(lines[0].attempts, 3);
  assert.deepEqual(lines[0].verifierExits, [1, 1, 0]);
});

test("one Attempt that passes: a single entry, held", async () => {
  const t = setup();
  await queue(t);
  t.env.STUB_TOOL_CALLS = "3";
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);

  const lines = outcomes(t);
  const list = entriesOf(lines[0]);
  assert.equal(list.length, 1);
  assert.equal(list[0].attempt, 1);
  assert.equal(list[0].turns, 3);
  assert.equal(list[0].end, "held");
  assert.equal(lines[0].turns, 3);
});

test("a Worker over the hard stop: its one Attempt is recorded as ended by the Gate step and as hard-stopped, with its denied calls counted", async () => {
  const t = setup();
  await queue(t);
  smallBudget(t.env, 1);
  t.fixture.setVerifierExits(1);
  t.env.STUB_TOOL_CALLS = "7";

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);

  const lines = outcomes(t);
  const list = entriesOf(lines[0]);
  assert.equal(list.length, 1);
  assert.equal(list[0].attempt, 1);
  assert.equal(list[0].end, "Verifier exit 1");
  assert.equal((list[0] as Entry & { hardStop?: boolean }).hardStop, true);
  assert.equal(list[0].turns, 7);
  assert.equal(lines[0].turns, 7);
});

test("a failed Attempt that is followed by a passing one: the first entry names the Gate step that failed", async () => {
  const t = setup();
  await queue(t);
  t.env.STUB_TOOL_CALLS = "1";
  for (const n of [1, 2]) attemptChange(t, n);
  t.fixture.setVerifierExits(1, 0);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);

  const list = entriesOf(outcomes(t)[0]);
  assert.deepEqual(list.map((e) => e.end), ["Verifier exit 1", "held"]);
});

test("every Ticket-level field the outcome line had before is still there", async () => {
  const t = setup();
  await queue(t);
  t.env.STUB_TOOL_CALLS = "1";
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);

  const line = outcomes(t)[0];
  for (const key of ["at", "ticket", "project", "role", "model", "attempts", "verifierExits", "turns", "state", "reason"]) {
    assert.ok(key in line, `outcome line keeps ${key}`);
  }
  assert.equal(line.state, "held");
  assert.equal(line.turns, 1);
});
