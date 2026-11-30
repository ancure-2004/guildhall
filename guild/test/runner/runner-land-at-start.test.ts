/**
 * `guild run` lands merged PRs when it starts (spec 0003, P1.11): the same pass `guild today` makes, once, before any Ticket is picked.
 * A merged PR's Ready Ticket is Landed; an unreachable GitHub changes nothing and the run goes on.
 */
import assert from "node:assert/strict";
import { test } from "../harness.ts";
import { ghCalls, withDelivery } from "../delivery-setup.ts";
import { outcomes, passingChange, queue, runner, setup, workerChanges, type Run } from "../runner-setup.ts";

/** A Project whose Ticket H-02 is Ready (delivered), with the stub gh's log. */
async function readyTicket(): Promise<{ t: Run; log: string }> {
  const t = setup();
  const { log } = withDelivery(t);
  await queue(t);
  workerChanges(t, passingChange);
  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready/);
  return { t, log };
}

const landed = (t: Run) => outcomes(t).filter((o) => o.state === "landed");

test("guild run marks a Ready Ticket whose PR is merged Landed, asking GitHub once", async () => {
  const { t, log } = await readyTicket();
  t.env.STUB_GH_PR_STATE = "merged";
  t.env.STUB_GH_MERGED_AT = "2026-11-20T10:00:00.000Z";
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Nothing queued/);
  assert.equal(landed(t).length, 1);
  assert.equal(landed(t)[0].ticket, "H-02");
  assert.equal(ghCalls(log).filter((c) => c.argv[0] === "pr" && c.argv[1] === "view").length, 1);
});

test("with GitHub unreachable the Ticket stays Ready, one line says so, and the run goes on", async () => {
  const { t } = await readyTicket();
  t.env.STUB_GH_PR_STATE = "unreachable";
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /GitHub could not be reached, so Ready Tickets were not checked/);
  assert.equal(landed(t).length, 0);
  assert.match(r.stdout, /Nothing queued/);
});
