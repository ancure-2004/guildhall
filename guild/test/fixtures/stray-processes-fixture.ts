/**
 * A small test file for stray-processes.test.ts, which runs it as a child `node --test`. It is not named
 * *.test.ts, so the suite never runs it: its tests fail or hang on purpose. STRAY_FIXTURE_DIR gets the
 * pids of each test's stub Worker (<name>.child.pid, its shell) and of the sleep in its process group
 * (<name>.grandchild.pid).
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { startProcess, test } from "../harness.ts";

const dir = process.env.STRAY_FIXTURE_DIR?.trim() || "";
if (!dir) throw new Error("STRAY_FIXTURE_DIR must be set and non-empty");

/** Start a stub Worker that never exits: a shell with a sleep in its process group, and wait for both pids. */
async function startStub(name: string): Promise<void> {
  const grandchild = join(dir, `${name}.grandchild.pid`);
  const child = join(dir, `${name}.child.pid`);
  startProcess("sh", ["-c", `sleep 1000 & echo $! > '${grandchild}'; echo $$ > '${child}'; wait`], {
    detached: true,
    stdio: "ignore",
  });
  while (!existsSync(child)) await new Promise((done) => setTimeout(done, 20));
}

test("fails on purpose", async () => {
  await startStub("fail");
  assert.fail("on purpose");
});

test("hangs", async () => {
  await startStub("hang");
  await new Promise(() => {});
});

test("passes", async () => {
  await startStub("pass");
});
