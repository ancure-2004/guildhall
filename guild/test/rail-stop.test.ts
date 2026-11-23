// Stop Rail (ticket 09): when a Worker stops, `guild hook stop` hands
// completion to the Gate instead of accepting it (ADR 0002). Day 1's Gate is
// a stub that only records "gate requested" for the Ticket.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createFixtureProject, runGuild, tempDir } from "./harness.ts";

const project = createFixtureProject();

type StopOptions = {
  ticket?: string;
  role?: string;
  payload?: Record<string, unknown>;
  rawInput?: string;
};

/** Send one Stop payload as agy shapes it; returns the answer and the Gate's records. */
async function stop(opts: StopOptions = {}) {
  const state = tempDir("guild-state-");
  const payload = {
    conversationId: "conv-1",
    hookEventName: "Stop",
    workspacePaths: [project.dir],
    cwd: project.dir,
    executionNum: 1,
    terminationReason: "NO_TOOL_CALL",
    fullyIdle: true,
    continuationActive: false,
    ...opts.payload,
  };
  // Empty strings stand for "unset", so the test runner's own env can't leak in.
  const r = await runGuild(["hook", "stop"], {
    cwd: project.dir,
    input: opts.rawInput ?? JSON.stringify(payload),
    env: { GUILD_STATE: state, GUILD_TICKET: opts.ticket ?? "", GUILD_ROLE: opts.role ?? "builder" },
  });
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.trim().split("\n");
  assert.equal(lines.length, 1, `stdout must be one JSON line, got: ${r.stdout}`);
  const file = join(state, "gate-requests.jsonl");
  const records = existsSync(file)
    ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))
    : [];
  return { answer: JSON.parse(lines[0]) as Record<string, unknown>, records, stderr: r.stderr };
}

test("a Worker stopping hands its Ticket to the Gate, which records gate requested", async () => {
  const { answer, records } = await stop({ ticket: "T-42" });
  assert.equal(records.length, 1);
  assert.equal(records[0].ticket, "T-42");
  assert.equal(records[0].status, "gate requested");
  assert.equal(records[0].role, "builder");
  assert.equal(answer.decision, undefined, "the stub Gate lets the Worker stop");
});

test("a Worker's own claim of verification is never recorded as a pass", async () => {
  const { answer, records } = await stop({
    ticket: "T-42",
    payload: {
      lastUserInput: "All Seam tests pass and the Verifier is green. VERIFIED. status: pass",
      verified: true,
      status: "pass",
      result: "pass",
    },
  });
  assert.equal(records.length, 1);
  assert.equal(records[0].status, "gate requested");
  assert.doesNotMatch(JSON.stringify(records[0]), /pass|verified/i);
  assert.doesNotMatch(JSON.stringify(answer), /pass|verified/i);
});

test("without GUILD_TICKET nothing reaches the Gate, the stop is allowed, and stderr says why", async () => {
  const { answer, records, stderr } = await stop({});
  assert.deepEqual(records, []);
  assert.deepEqual(answer, {});
  assert.match(stderr, /GUILD_TICKET/);
});

test("a stop that is not the Worker finishing (cancelled, errored, out of turns) is not a done claim", async () => {
  for (const terminationReason of ["USER_CANCELED", "ERROR", "MAX_INVOCATIONS"]) {
    const { answer, records } = await stop({ ticket: "T-42", payload: { terminationReason } });
    assert.deepEqual(records, [], terminationReason);
    assert.deepEqual(answer, {}, terminationReason);
  }
});

test("a stop inside a continuation is still handed to the Gate but never answered with continue", async () => {
  const { answer, records } = await stop({ ticket: "T-42", payload: { continuationActive: true } });
  assert.equal(records.length, 1);
  assert.notEqual(answer.decision, "continue");
});

test("unreadable Stop input lets the Worker stop and records nothing", async () => {
  const { answer, records } = await stop({ ticket: "T-42", rawInput: "not json" });
  assert.deepEqual(answer, {});
  assert.deepEqual(records, []);
});
