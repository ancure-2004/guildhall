/**
 * A delivered Ticket's PR closes its Issue (day 6, C1; ADR 0010): the PR body the stub `gh` receives says `Closes #<n>` when the
 * Ticket has an Issue (made by `guild ticket add`), and nothing of the kind when it has none.
 */
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "../harness.ts";
import { flagValue, prCreates, withDelivery } from "../delivery-setup.ts";
import { passingChange, queue, runner, setup, workerChanges } from "../runner-setup.ts";

test("a delivered Ticket with an Issue opens a PR whose body closes it", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  await queue(t);
  workerChanges(t, passingChange);
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const body = prCreates(log)[0]?.bodyFile ?? "";
  assert.match(body, /^Closes #7\.?$/m);
});

test("a delivered Ticket without an Issue opens a PR that closes nothing", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  await queue(t);
  rmSync(join(t.state, "runs", "H-02", "issue.json"));
  workerChanges(t, passingChange);
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.doesNotMatch(prCreates(log)[0]?.bodyFile ?? "", /Closes #/);
  assert.equal(flagValue(prCreates(log)[0], "--title"), "Add a constant H-02", "no Issue number in the PR title");
});
