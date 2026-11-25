import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { startGuild } from "./harness.ts";
import { endedWithin, lockFile, outcomes, plantLock, queue, runner, setup, workerChanges, passingChange } from "./runner-setup.ts";

test("a Verifier lock left by a dead process is taken over, and the Ticket is held and the lock released", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  const dead = spawnSync(process.execPath, ["-e", ""]).pid;
  plantLock(t, { pid: dead, ticket: "H-01", since: new Date().toISOString() });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: Verifier exit 0/);
  assert.match(r.stdout, /H-02: held - Gate passed/);
  assert.equal(existsSync(lockFile(t)), false, "the lock is released at the end");
  assert.equal(outcomes(t).length, 1);
});

test("a Verifier lock held by another live guild process is waited for, not taken", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  /** A Node process whose command line names guild, so it counts as a live guild process. */
  const holder = spawn(process.execPath, ["-e", "setTimeout(() => {}, 300000)", "guild"]);
  plantLock(t, { pid: holder.pid ?? 0, ticket: "H-01", since: new Date().toISOString() });
  const run = startGuild(["run"], { env: t.env });
  try {
    const early = await endedWithin(run.result, 2_000);
    assert.equal(early, undefined, "the Ticket waits while the holder lives");
    assert.match(readFileSync(lockFile(t), "utf8"), new RegExp(`"pid":${holder.pid}`), "the holder's lock is untouched");

    holder.kill("SIGKILL");
    const r = await endedWithin(run.result, 20_000);
    assert.ok(r !== undefined, "the run ends once the holder is gone");
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /H-02: held - Gate passed/);
    assert.equal(existsSync(lockFile(t)), false);
  } finally {
    holder.kill("SIGKILL");
    run.child.kill("SIGKILL");
  }
});
