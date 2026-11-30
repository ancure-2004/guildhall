import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test, startGuild, until } from "../harness.ts";
import { endedWithin, killSleeper, outcomes, queue, runner, setup, sleeperAlive, sleepyVerifier, workerChanges, passingChange } from "../runner-setup.ts";

test("a ./verify that never ends is stopped at the Gate timeout, re-run once, and the Ticket is Blocked; its group is gone", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  const sleeper = sleepyVerifier(t, 300);
  t.env.GUILD_GATE_STEP_TIMEOUT_MS = "500";
  const startedFile = join(t.evidence, "H-02", "attempt-1", "verify.started");

  const run = startGuild(["run"], { env: t.env });
  try {
    const r = await endedWithin(run.result, 30_000);
    assert.ok(r !== undefined, "guild run ended");
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /H-02: blocked - the Verifier could not run twice \[timed out after 500 ms\]/);
    assert.deepEqual(outcomes(t)[0].verifierExits, [-1, -1]);
    assert.ok(existsSync(startedFile), "the Verifier started");
    assert.ok(await until(() => !sleeperAlive(sleeper), 5_000), "the Verifier's process group is stopped");
  } finally {
    run.child.kill("SIGKILL");
    killSleeper(sleeper);
  }
});

test("a Seam test that never ends fails each Attempt at the Gate timeout, and the reason names it", async () => {
  const t = setup();
  await queue(t, "H-02", "builder", { seamTests: ["sleep 300"] });
  t.env.GUILD_GATE_STEP_TIMEOUT_MS = "500";

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - 3 Attempts failed; last: Seam tests: sleep 300: timed out after 500 ms/);
  assert.equal(outcomes(t)[0].attempts, 3);
});

test("Ctrl-C on guild run stops a running ./verify's process group too", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  const sleeper = sleepyVerifier(t, 300);
  const startedFile = join(t.evidence, "H-02", "attempt-1", "verify.started");

  const run = startGuild(["run"], { env: t.env });
  try {
    assert.ok(await until(() => existsSync(startedFile), 30_000), "the Verifier started");
    run.child.kill("SIGINT");
    const r = await endedWithin(run.result, 15_000);
    assert.ok(r !== undefined, "guild run ended after the signal");
    assert.ok(await until(() => !sleeperAlive(sleeper), 5_000), "the Verifier's process group is stopped");
  } finally {
    run.child.kill("SIGKILL");
    killSleeper(sleeper);
  }
});
