/**
 * For stray-processes.test.ts: two tests that start `guild run` through the harness, with a stub Worker that
 * never exits (STUB_HANG), and end early: one by failing, one by timing out. STRAY_FIXTURE_DIR gets
 * <name>.runner.pid (the guild run) and <name>.worker.pid (the stub Worker, in its own process group).
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startGuild, tempDir, test, until } from "../harness.ts";
import { queue, setup } from "../runner-setup.ts";

const dir = process.env.STRAY_FIXTURE_DIR?.trim() || "";
if (!dir) throw new Error("STRAY_FIXTURE_DIR must be set and non-empty");

/** Start `guild run` with a stub Worker that never exits, and wait until the Worker has started. */
async function startHungRun(name: string): Promise<void> {
  const t = setup();
  await queue(t);
  t.env.STUB_HANG = "1";
  t.env.STUB_ENV_DIR = tempDir("stray-stub-");
  const workerPid = join(t.env.STUB_ENV_DIR, "H-02.pid");
  const run = startGuild(["run"], { env: t.env });
  writeFileSync(join(dir, `${name}.runner.pid`), String(run.child.pid));
  assert.ok(await until(() => existsSync(workerPid), 12_000), "the stub Worker started");
  writeFileSync(join(dir, `${name}.worker.pid`), readFileSync(workerPid, "utf8"));
}

test("guild run fails on purpose", async () => {
  await startHungRun("run-fail");
  assert.fail("on purpose");
});

test("guild run hangs", async () => {
  await startHungRun("run-hang");
  await new Promise(() => {});
});
