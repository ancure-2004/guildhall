/**
 * `guild ticket retry` on a Ticket the Runner had started (P1.4b; found on the Day 6 proof): releasing its Blocked hold alone put it back in
 * flight, so `guild run <id>` refused it as not queued. Through `guild run` with the stub Adapter and a failing Verifier.
 */
import assert from "node:assert/strict";
import { runGuild, test } from "../harness.ts";
import { passingChange, queue, runner, setup, today, workerChanges } from "../runner-setup.ts";

test("a Ticket Blocked after it started is queued again by retry, and guild run takes it", async () => {
  const t = setup();
  await queue(t, "H-02");
  workerChanges(t, passingChange, "H-02");
  t.fixture.setVerifierExits(1);
  const first = await runner(t);
  assert.match(first.stdout, /H-02: blocked/);

  const retry = await runGuild(["ticket", "retry", "H-02"], { env: t.env });
  assert.equal(retry.code, 0, retry.stderr);
  assert.match((await today(t.env, "herald")).section, /queued\s+ticket\s+H-02/);
  const again = await runGuild(["run", "H-02"], { env: t.env });
  assert.doesNotMatch(again.stderr, /is not a queued Ticket/);
  assert.match(again.stdout, /H-02: attempt 1 of 3/);
});
