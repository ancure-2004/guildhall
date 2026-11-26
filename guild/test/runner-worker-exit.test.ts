import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { alive, test, tempDir, until } from "./harness.ts";
import { passingChange, queue, runner, setup, workerChanges } from "./runner-setup.ts";

/** Kill the background process a test recorded (by its pid file), so a failing test leaves nothing behind. */
function killLeftover(pidFile: string): void {
  try {
    const pid = Number(readFileSync(pidFile, "utf8"));
    if (alive(pid)) process.kill(pid, "SIGKILL");
  } catch {
    return;
  }
}

test("a background process a Worker leaves behind is gone once the Worker exits, and the Ticket still runs its Gate", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  const pidFile = join(tempDir("guild-stub-background-"), "sleep.pid");
  t.env.STUB_BACKGROUND = pidFile;

  try {
    const r = await runner(t);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /H-02: Worker exited 0/);
    assert.match(r.stdout, /H-02: held - Gate passed/);

    const pid = Number(readFileSync(pidFile, "utf8"));
    assert.ok(await until(() => !alive(pid), 5_000), "the background sleep the Worker left is gone");
  } finally {
    killLeftover(pidFile);
  }
});

test("a leftover that ignores SIGTERM and has closed its pipes is gone by the time the Worker step is over", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  const pidFile = join(tempDir("guild-stub-trap-"), "leftover.pid");
  t.env.STUB_BACKGROUND_TRAP = pidFile;

  try {
    const r = await runner(t);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /H-02: Worker exited 0/);
    const pid = Number(readFileSync(pidFile, "utf8"));
    assert.equal(alive(pid), false, "the leftover was stopped (SIGKILL after the grace period) before the Worker step ended");
  } finally {
    killLeftover(pidFile);
  }
});
