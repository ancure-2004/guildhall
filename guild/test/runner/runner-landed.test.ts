/**
 * Landed (day-4 ticket 11), at the `guild today` Seam: `guild today` asks GitHub (a stub `gh`, fixtures/stub-gh.ts) once for the
 * state of each Ready Ticket's PR. A merged one becomes Landed (done in the Backlog, one outcome line); an open one is left; a closed
 * one is shown, not changed; an unreachable GitHub changes nothing and says so in one line.
 */
import assert from "node:assert/strict";
import { test } from "../harness.ts";
import { ghCalls, withDelivery } from "../delivery-setup.ts";
import { outcomes, passingChange, queue, runner, setup, today, workerChanges, type Run } from "../runner-setup.ts";

const PR = "https://github.com/stub-owner/stub-repo/pull/7";

/** A Project whose Ticket H-02 has been delivered: Ready, with the stub gh's log. */
async function readyTicket(): Promise<{ t: Run; log: string }> {
  const t = setup();
  const { log } = withDelivery(t);
  await queue(t);
  workerChanges(t, passingChange);
  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready/);
  return { t, log };
}

/** The PR views the stub recorded. */
const views = (log: string) => ghCalls(log).filter((c) => c.argv[0] === "pr" && c.argv[1] === "view");

test("a merged PR's Ticket becomes Landed: no longer listed as active, and one outcome line says so", async () => {
  const { t, log } = await readyTicket();
  t.env.STUB_GH_PR_STATE = "merged";
  t.env.STUB_GH_MERGED_AT = "2026-11-20T10:00:00.000Z";

  const board = await today(t.env, "herald");
  assert.equal(board.section, "", "a Landed Ticket is not active");
  assert.equal(views(log).length, 1);
  assert.deepEqual(views(log)[0].argv, ["pr", "view", PR, "--json", "state,mergedAt"]);
  const landed = outcomes(t).filter((o) => o.state === "landed");
  assert.equal(landed.length, 1);
  assert.equal(landed[0].ticket, "H-02");
  assert.equal(landed[0].pr, PR);
  assert.equal(landed[0].mergedAt, "2026-11-20T10:00:00.000Z");

  const again = await today(t.env, "herald");
  assert.equal(again.section, "");
  assert.equal(views(log).length, 1, "a Landed Ticket is not asked about again");
  assert.equal(outcomes(t).filter((o) => o.state === "landed").length, 1);
});

test("an open PR leaves its Ticket Ready, with no outcome line", async () => {
  const { t } = await readyTicket();
  t.env.STUB_GH_PR_STATE = "open";
  const board = await today(t.env, "herald");
  assert.match(board.section, /ready +ticket +H-02/);
  assert.equal(outcomes(t).filter((o) => o.state === "landed").length, 0);
});

test("a PR closed without merging is shown, and its Ticket stays Ready", async () => {
  const { t } = await readyTicket();
  t.env.STUB_GH_PR_STATE = "closed";
  const board = await today(t.env, "herald");
  assert.match(board.section, /ready +ticket +H-02[\s\S]*PR closed without merging/);
  assert.equal(outcomes(t).filter((o) => o.state === "landed").length, 0);
});

test("with GitHub unreachable, guild today still prints the day, says so in one line, and changes nothing", async () => {
  const { t } = await readyTicket();
  t.env.STUB_GH_PR_STATE = "unreachable";
  const board = await today(t.env, "herald");
  assert.match(board.section, /ready +ticket +H-02/);
  assert.equal(board.all.split("\n").filter((l) => /GitHub/.test(l)).length, 1);
  assert.match(board.all, /GitHub could not be reached, so Ready Tickets were not checked/);
  assert.equal(outcomes(t).filter((o) => o.state === "landed").length, 0);
});

test("with nothing Ready, guild today makes no gh call at all", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  await queue(t);
  await today(t.env, "herald");
  assert.equal(ghCalls(log).length, 0);
});
