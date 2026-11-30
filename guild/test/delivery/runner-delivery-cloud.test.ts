/**
 * Delivery for a cloud Ticket (Day 6 ticket C5.1; ADR 0010), through `guild run` with the stub `gh` and a stub Cloud Adapter that pushes
 * `guild/<ticket>` to a bare origin: the branch is already there, so nothing is pushed, and the PR is opened only while origin still holds
 * the commit the Gate checked.
 */
import assert from "node:assert/strict";
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, tempDir } from "../harness.ts";
import { flagValue, ghCalls, prCreates, withDelivery } from "../delivery-setup.ts";
import { outcomes, queue, runner, setup, withCloudAdapter, type Run } from "../runner-setup.ts";

/** The commit a bare repo's `guild/<ticket>` points at. */
const tipOn = (t: Run, bare: string, ticket: string): string => t.fixture.git("-C", bare, "rev-parse", `refs/heads/guild/${ticket}`).trim();

/** Wrap the Run's local Adapter (the stub, which also plays the Reviewer) so that the Reviewer, after the Gate and before delivery, first pushes one more commit to guild/<ticket> on origin. */
function branchMovesDuringReview(t: Run, bare: string): void {
  const dir = tempDir("guild-mover-");
  const file = join(dir, "adapter.sh");
  writeFileSync(file, `#!/bin/sh
if [ "$GUILD_ROLE" = reviewer ]; then
  w=$(mktemp -d)
  git clone -q "${bare}" "$w/r" && cd "$w/r" && git checkout -q "guild/$GUILD_TICKET" && echo moved > moved.txt && git add moved.txt && git -c user.name=x -c user.email=x@example.com commit -qm moved && git push -q origin HEAD:"refs/heads/guild/$GUILD_TICKET"
  cd / && rm -rf "$w"
fi
exec ${t.env.GUILD_ADAPTER ?? ""} "$@"
`);
  chmodSync(file, 0o755);
  t.env.GUILD_ADAPTER = file;
}

test("a cloud Ticket whose branch still holds the checked commit gets one PR from guild/<ticket>, and nothing is pushed", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  await queue(t, "H-02", "builder", { where: "cloud" });
  withCloudAdapter(t, bare);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const pushedSha = tipOn(t, bare, "H-02");
  assert.match(r.stdout, new RegExp(`H-02: guild/H-02 is on origin at ${pushedSha.slice(0, 8)}, the commit the Gate checked; nothing pushed`));
  assert.doesNotMatch(r.stdout, /H-02: pushed guild/);
  const creates = prCreates(log);
  assert.equal(creates.length, 1, JSON.stringify(ghCalls(log).map((c) => c.argv)));
  assert.equal(flagValue(creates[0], "--head"), "guild/H-02");
  assert.equal(outcomes(t)[0].state, "ready");
});

test("a cloud Ticket whose branch moved after the Gate is Blocked with both commits, and no PR is opened", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  await queue(t, "H-02", "builder", { where: "cloud" });
  withCloudAdapter(t, bare);
  branchMovesDuringReview(t, bare);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const checked = (outcomes(t)[0].perAttempt as Array<{ checkedCommit?: string }>)[0].checkedCommit ?? "";
  const moved = tipOn(t, bare, "H-02");
  assert.notEqual(moved, checked);
  assert.match(r.stdout, new RegExp(`H-02: blocked - the branch moved after the Gate: ${checked.slice(0, 8)} != ${moved.slice(0, 8)}`));
  assert.equal(prCreates(log).length, 0);
});
