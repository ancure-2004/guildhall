/**
 * PR delivery (day-4 ticket 10), at the `guild run` Seam: the fixture Project's `origin` is a local bare repo and `gh` is a stub
 * (fixtures/stub-gh.ts) that records what it was asked. A reviewed Ticket's branch is pushed, one PR opened, the Ticket is Ready.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "./harness.ts";
import { flagValue, ghCalls, prCreates, remoteBranches, withDelivery } from "./delivery-setup.ts";
import { outcomes, passingChange, queue, runner, setup, today, workerChanges } from "./runner-setup.ts";

test("a reviewed Ticket's branch is pushed and one PR is opened with gh against main; the Ticket is Ready with its PR link and its copy is gone", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  await queue(t);
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: ready - https:\/\/github\.com\/stub-owner\/stub-repo\/pull\/7/);
  assert.deepEqual(remoteBranches(t, bare), ["guild/H-02", "main"]);
  assert.equal(t.fixture.git("-C", bare, "show", "guild/H-02:src/new.ts"), "export const n = 2;");
  const creates = prCreates(log);
  assert.equal(creates.length, 1);
  const call = creates[0];
  assert.equal(flagValue(call, "--base"), "main");
  assert.equal(flagValue(call, "--head"), "guild/H-02");
  assert.match(flagValue(call, "--repo") ?? "", /^[\w.-]+\/guild-origin-[\w-]+$/);
  assert.equal(flagValue(call, "--title"), "H-02: Add a constant");
  assert.ok(flagValue(call, "--body-file"));
  const out = outcomes(t)[0];
  assert.equal(out.state, "ready");
  assert.equal(out.pr, "https://github.com/stub-owner/stub-repo/pull/7");
  assert.match((await today(t.env, "herald")).section, /ready +ticket +H-02 .*\n +Ready: https:\/\/github\.com\/stub-owner\/stub-repo\/pull\/7/);
  assert.equal(existsSync(join(t.projects, "herald--H-02")), false, "the copy is deleted after Ready");
  assert.equal(ghCalls(log).some((c) => c.argv.includes("merge")), false);
});
