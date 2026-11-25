import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { startGuild, tempDir } from "./harness.ts";
import { endedWithin, killRecorded, notified, passingChange, queue, runner, setup, until, workerChanges } from "./runner-setup.ts";

const ENDS = (t: Parameters<typeof notified>[0]) => notified(t).filter((n) => n.startsWith("Guildhall: run finished|"));

test("a normal run ends with exactly one end-of-run notification", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(ENDS(t).length, 1, ENDS(t).join("\n"));
});

test("interrupting guild run sends one end-of-run notification saying it was interrupted, before it exits", async () => {
  const t = setup();
  await queue(t);
  t.env.STUB_HANG = "1";
  t.env.STUB_ENV_DIR = tempDir("guild-stub-env-");
  const pidFile = join(t.env.STUB_ENV_DIR, "H-02.pid");

  const run = startGuild(["run"], { env: t.env });
  try {
    assert.ok(await until(() => existsSync(pidFile), 20_000), "the stub Worker started");
    run.child.kill("SIGINT");
    const r = await endedWithin(run.result, 15_000);
    assert.ok(r !== undefined, "guild run ended");
    const ends = ENDS(t);
    assert.equal(ends.length, 1, ends.join("\n"));
    assert.match(ends[0], /^Guildhall: run finished\|interrupted; /);
  } finally {
    run.child.kill("SIGKILL");
    killRecorded(pidFile);
  }
});
