/** Day 3's rule at the `guild run` Seam (day-4 ticket 11): a Ticket without `continues:` whose branch `guild/<id>` already exists is Blocked, wherever it exists: the Master's copy, its kept copy, or the remote. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "../harness.ts";
import { remoteBranches, withDelivery } from "../delivery-setup.ts";
import { passingChange, queue, runner, setup, workerChanges } from "../runner-setup.ts";

test("a branch that exists only on the remote Blocks the Ticket, and nothing is cloned, pushed or deleted", async () => {
  const t = setup();
  const { bare } = withDelivery(t);
  t.fixture.git("push", "-q", "origin", "main:refs/heads/feat/add-a-constant-h-02");
  await queue(t);
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - branch feat\/add-a-constant-h-02 already exists on origin/);
  assert.equal(existsSync(join(t.projects, "herald--H-02")), false);
  assert.deepEqual(remoteBranches(t, bare), ["feat/add-a-constant-h-02", "main"]);
});
