/**
 * Evidence clean-up (day-4 ticket 11), at the `guild today` Seam: the screenshots a Ticket's PR linked are deleted from the Evidence
 * repo (gh api, the stub) once the Ticket landed more than 30 days ago, once; younger Evidence is kept; a failed delete is left for next time.
 */
import assert from "node:assert/strict";
import { test } from "../harness.ts";
import { deliverySettings, ghCalls, screenshotVerifier, withDelivery } from "../delivery-setup.ts";
import { passingChange, queue, runner, setup, today, workerChanges, type Run } from "../runner-setup.ts";

const daysAgo = (n: number): string => new Date(Date.now() - n * 86_400_000).toISOString();

/** H-02 delivered with two screenshots, and the stub gh's log. */
async function readyWithShots(): Promise<{ t: Run; log: string }> {
  const t = setup();
  const { log } = withDelivery(t);
  deliverySettings(t, { evidenceRepo: "evidence-owner/evidence-store" });
  screenshotVerifier(t, ["home.png", "lead.png"]);
  await queue(t, "H-02", "builder", { visual: true });
  workerChanges(t, passingChange);
  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready/);
  return { t, log };
}

/** The paths the delivery uploaded to the Evidence repo (the stub gh's PUT calls). */
const uploaded = (log: string): string[] => ghCalls(log).filter((c) => c.argv.includes("PUT")).map((c) => c.argv.find((a) => a.startsWith("repos/")) ?? "");

/** The DELETE calls to the Evidence repo, as their paths. */
const deletes = (log: string): string[] => ghCalls(log).filter((c) => c.argv.includes("DELETE")).map((c) => c.argv.find((a) => a.startsWith("repos/")) ?? "");

test("Evidence of a Ticket landed over 30 days ago is deleted with its sha, once", async () => {
  const { t, log } = await readyWithShots();
  t.env.STUB_GH_PR_STATE = "merged";
  t.env.STUB_GH_MERGED_AT = daysAgo(40);

  const first = await today(t.env, "herald");
  const puts = uploaded(log);
  assert.ok(puts.length >= 2 && puts.every((p) => p.startsWith("repos/evidence-owner/evidence-store/contents/herald/H-02/")));
  assert.deepEqual(deletes(log), puts, "every uploaded file is deleted, in order");
  const del = ghCalls(log).find((c) => c.argv.includes("DELETE"));
  assert.equal((JSON.parse(del?.stdin ?? "{}") as { sha: string }).sha, "stub-sha");
  assert.match(first.all, /Evidence of H-02 deleted/);

  await today(t.env, "herald");
  assert.equal(deletes(log).length, uploaded(log).length, "deleted once");
});

test("Evidence of a Ticket that landed recently is kept", async () => {
  const { t, log } = await readyWithShots();
  t.env.STUB_GH_PR_STATE = "merged";
  t.env.STUB_GH_MERGED_AT = daysAgo(5);
  await today(t.env, "herald");
  assert.deepEqual(deletes(log), []);
});

test("a failed delete leaves the Evidence for next time, with one line", async () => {
  const { t, log } = await readyWithShots();
  t.env.STUB_GH_PR_STATE = "merged";
  t.env.STUB_GH_MERGED_AT = daysAgo(40);
  const failing = await today({ ...t.env, STUB_GH_FAIL: "api" }, "herald");
  assert.match(failing.all, /Evidence of H-02 not fully deleted, left for next time/);
  assert.equal(failing.all.split("\n").filter((l) => /Evidence of H-02/.test(l)).length, 1);
  assert.deepEqual(deletes(log), []);

  await today(t.env, "herald");
  assert.deepEqual(deletes(log), uploaded(log));
});
