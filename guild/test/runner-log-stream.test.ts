import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startGuild, tempDir } from "./harness.ts";
import { queue, setup, until } from "./runner-setup.ts";

test("a Worker's output is in its worker.log while the Worker is still running", async () => {
  const t = setup();
  await queue(t);
  const release = join(tempDir("guild-release-"), "release");
  t.env.STUB_PRINT = "a line printed before the release";
  t.env.STUB_WAIT_FILE = release;
  const log = join(t.state, "runs", "H-02", "attempt-1", "worker.log");

  const run = startGuild(["run"], { env: t.env });
  try {
    const streamed = await until(() => existsSync(log) && readFileSync(log, "utf8").includes("a line printed before the release"), 20_000);
    assert.ok(streamed, "worker.log held the line while the Worker waited");
  } finally {
    writeFileSync(release, "");
  }
  const r = await run.result;
  assert.equal(r.code, 0, r.stderr);
  assert.match(readFileSync(log, "utf8"), /a line printed before the release/);
});
