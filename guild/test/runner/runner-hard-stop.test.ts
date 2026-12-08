import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test, startGuild, tempDir, alive, until } from "../harness.ts";
import { endedWithin, outcomes, queue, runner, setup, smallBudget } from "../runner-setup.ts";

/** Kill the stub Worker a test recorded (by its pid file), so a failing test leaves no process behind. */
function killStub(pidFile: string): void {
  if (!existsSync(pidFile)) return;
  const pid = Number(readFileSync(pidFile, "utf8"));
  if (alive(pid)) process.kill(pid, "SIGKILL");
}

test("a Worker that ignores the hard stop is stopped after the grace period: Blocked too big, no stub process left", async () => {
  const t = setup();
  await queue(t);
  smallBudget(t.env, 1);
  t.fixture.setVerifierExits(1);
  t.env.GUILD_HARD_STOP_GRACE_MS = "500";
  t.env.STUB_TOOL_CALLS = "7";
  t.env.STUB_HANG = "1";
  t.env.STUB_ENV_DIR = tempDir("guild-stub-env-");
  const pidFile = join(t.env.STUB_ENV_DIR, "H-02.pid");

  const run = startGuild(["run"], { env: t.env });
  try {
    const started = Date.now();
    const r = await endedWithin(run.result, 25_000);
    assert.ok(r !== undefined, "guild run ended instead of hanging");
    assert.equal(r.code, 0, r.stderr);
    assert.ok(Date.now() - started < 22_000, "guild run ended within a few seconds of the hard stop");
    assert.match(r.stdout, /H-02: blocked - too big, split it: the Worker hit the 5-turn hard stop/);
    assert.equal(existsSync(join(t.state, "runs", "H-02", "attempt-2")), false, "no second Attempt");

    const pid = Number(readFileSync(pidFile, "utf8"));
    assert.ok(await until(() => !alive(pid), 5_000), "the stub Worker is gone");

    const lines = outcomes(t);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].state, "blocked");
    assert.equal(lines[0].attempts, 1);
    const turns = Number(lines[0].turns);
    assert.ok(turns > 5 && turns <= 7, `turns past the 5-turn hard stop, at most the stub's 7 (a busy machine may stop it after 6): ${turns}`);
  } finally {
    run.child.kill("SIGKILL");
    killStub(pidFile);
  }
});

test("interrupting guild run stops the Worker's process group; the next run Blocks the stranded Ticket", async () => {
  const t = setup();
  await queue(t);
  t.env.STUB_HANG = "1";
  t.env.STUB_ENV_DIR = tempDir("guild-stub-env-");
  const pidFile = join(t.env.STUB_ENV_DIR, "H-02.pid");

  const run = startGuild(["run"], { env: t.env });
  try {
    assert.ok(await until(() => existsSync(pidFile), 20_000), "the stub Worker started");
    run.child.kill("SIGTERM");
    const r = await endedWithin(run.result, 15_000);
    assert.ok(r !== undefined, "guild run ended after the signal");

    const pid = Number(readFileSync(pidFile, "utf8"));
    assert.ok(await until(() => !alive(pid), 5_000), "the stub Worker's process group is stopped");

    const next = await runner(t);
    assert.equal(next.code, 0, next.stderr);
    assert.match(next.stdout, /H-02: blocked - the Runner stopped while this Ticket was in flight/);
  } finally {
    run.child.kill("SIGKILL");
    killStub(pidFile);
  }
});
