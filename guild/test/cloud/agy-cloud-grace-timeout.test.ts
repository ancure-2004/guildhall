/**
 * Cloud Worker grace timeout tests (adapters/agy/cloud-worker.ts).
 * Verifies that after GUILD-DONE + origin branch confirmation:
 * 1. A session that finishes and exits within GUILD_CLOUD_GRACE_MS is not killed early.
 * 2. A hanging child process that ignores SIGTERM is terminated after GUILD_CLOUD_GRACE_MS and still exits 0 with cloud-done.json.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "../harness.ts";
import { fixture, runCloudWorker } from "../agy-cloud-fixture.ts";

test("cloud worker gives session GUILD_CLOUD_GRACE_MS to exit cleanly after GUILD-DONE + origin push", () => {
  const f = fixture({
    extra: {
      GUILD_CLOUD_GRACE_MS: "1500",
      GUILD_CLOUD_LIMIT_MS: "5000",
    },
    customAgyBody: `exec node "${join(process.cwd(), "guild/test/cloud")}/../../.." && exit 1`,
  });
  const helper = join(f.bin, "grace-agy.cjs");
  writeFileSync(
    helper,
    `
const { execSync } = require("node:child_process");
const ticket = process.env.GUILD_TICKET || "H-02";
const dir = process.env.GUILD_PROJECT_DIR;
execSync("git -C " + dir + " push origin HEAD:refs/heads/guild/" + ticket, { stdio: "ignore" });
process.stdout.write((process.argv[process.argv.length - 1] || "") + "\\n");
process.stdout.write("\\nGUILD-DONE\\n");
setTimeout(() => {
  process.stdout.write("CLEAN_EXIT_AFTER_DONE\\n");
  process.exit(0);
}, 600);
`,
  );
  writeFileSync(join(f.bin, "agy"), `#!/bin/sh\nexec node "${helper}" "$@"\n`);
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(f.attemptDir, "cloud-done.json")), "cloud-done.json written");
  const screen = readFileSync(join(f.attemptDir, "screen.txt"), "utf8");
  assert.ok(screen.includes("CLEAN_EXIT_AFTER_DONE"), "session was allowed to exit cleanly within grace period");
});

test("cloud worker terminates hanging child process after GUILD_CLOUD_GRACE_MS and exits 0 with cloud-done.json", () => {
  const f = fixture({
    extra: {
      GUILD_CLOUD_GRACE_MS: "100",
      GUILD_CLOUD_LIMIT_MS: "15000",
      FAKE_SKIP_COLOR: "1",
      FAKE_SKIP_TRUST: "1",
    },
    customAgyBody: `
      sh -c 'trap "" TERM; sleep 60' >/dev/null 2>&1 &
      echo $! > "$FAKE_RECORD_DIR/hang.pid"
      exec node "$(dirname "$0")/fake-cloud-agy.cjs" "$@"
    `,
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(f.attemptDir, "cloud-done.json")), "cloud-done.json written");
  const pidFile = join(f.record, "hang.pid");
  assert.ok(existsSync(pidFile), "hanging child pid recorded");
  const pid = Number(readFileSync(pidFile, "utf8").trim());
  let alive = true;
  try {
    process.kill(pid, 0);
  } catch {
    alive = false;
  }
  assert.equal(alive, false, "hanging child process was terminated");
});
