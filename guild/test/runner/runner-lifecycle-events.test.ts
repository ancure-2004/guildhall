/**
 * Structured NDJSON lifecycle event tests (Step 4.3, Spec 0011, rq-notify-the-chief-automatically-on-ticket-79).
 * Drives real `guild run` and `guild today` transitions and asserts `state/events.jsonl` receives
 * `Ready`, `Blocked`, and `Done` events (and skips `held`).
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { withDelivery } from "../delivery-setup.ts";
import { test } from "../harness.ts";
import { passingChange, queue, runner, setup, today, workerChanges, type Run } from "../runner-setup.ts";

type LifecycleEvent = {
  schemaVersion: number;
  at: string;
  event: "Ready" | "Blocked" | "Done";
  ticket: string;
  project: string;
  pr?: string;
  reason?: string;
};

function readEvents(t: Run): LifecycleEvent[] {
  const file = join(t.state, "events.jsonl");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as LifecycleEvent);
}

test("a Blocked Ticket emits a structured Blocked event to state/events.jsonl", async () => {
  const t = setup();
  await queue(t);
  t.env.STUB_REVIEW = "garbage";

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked/);

  const events = readEvents(t);
  assert.equal(events.length, 1);
  assert.equal(events[0].schemaVersion, 1);
  assert.equal(events[0].event, "Blocked");
  assert.equal(events[0].ticket, "H-02");
  assert.equal(events[0].project, "herald");
  assert.ok(typeof events[0].at === "string" && events[0].at.length > 0);
  assert.ok(typeof events[0].reason === "string" && events[0].reason.length > 0);
});

test("a held Ticket (no origin remote) does not emit a lifecycle event", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);

  assert.deepEqual(readEvents(t), []);
});

test("a Ready PR emits Ready, and merging it emits Done to state/events.jsonl", async () => {
  const t = setup();
  withDelivery(t);
  await queue(t);
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: ready/);

  const afterReady = readEvents(t);
  assert.equal(afterReady.length, 1);
  assert.equal(afterReady[0].schemaVersion, 1);
  assert.equal(afterReady[0].event, "Ready");
  assert.equal(afterReady[0].ticket, "H-02");
  assert.equal(afterReady[0].project, "herald");
  assert.match(afterReady[0].pr ?? "", /^https:\/\/github\.com\//);

  t.env.STUB_GH_PR_STATE = "merged";
  t.env.STUB_GH_MERGED_AT = "2026-12-31T10:00:00.000Z";
  await today(t.env, "herald");

  const afterMerge = readEvents(t);
  assert.equal(afterMerge.length, 2);
  assert.equal(afterMerge[1].schemaVersion, 1);
  assert.equal(afterMerge[1].event, "Done");
  assert.equal(afterMerge[1].ticket, "H-02");
  assert.equal(afterMerge[1].project, "herald");
  assert.equal(afterMerge[1].pr, afterReady[0].pr);
  assert.equal(afterMerge[1].reason, "PR merged");
});
