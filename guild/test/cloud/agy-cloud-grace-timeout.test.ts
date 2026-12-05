/**
 * Cloud Worker grace timeout tests (adapters/agy/cloud-worker.ts).
 * Verifies that after GUILD-DONE + origin branch confirmation:
 * 1. A Cloud Worker Attempt that finishes and exits within GUILD_CLOUD_GRACE_MS is not killed early and writes worker.log.
 * 2. A hanging child process that ignores SIGTERM is terminated after GUILD_CLOUD_GRACE_MS and still exits 0 with cloud-done.json.
 * 3. GUILD_CLOUD_GRACE_MS=0 stops immediately once the branch is confirmed on origin.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "../harness.ts";
import { fixture, runCloudWorker } from "../agy-cloud-fixture.ts";

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test("Cloud Worker gives Attempt GUILD_CLOUD_GRACE_MS to exit cleanly after GUILD-DONE + origin push and writes worker.log", () => {
  const f = fixture({
    extra: {
      GUILD_CLOUD_GRACE_MS: "1500",
      GUILD_CLOUD_LIMIT_MS: "5000",
      FAKE_SKIP_COLOR: "1",
      FAKE_SKIP_TRUST: "1",
    },
    customAgyBody: `
      git -C "$GUILD_PROJECT_DIR" push -q origin "HEAD:refs/heads/guild/$GUILD_TICKET"
      printf '%s\nSummary before done\n\nGUILD-DONE\n' "$*"
      sleep 0.6
      printf 'CLEAN_EXIT_AFTER_DONE\n'
    `,
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(f.attemptDir, "cloud-done.json")), "cloud-done.json written");
  assert.ok(existsSync(join(f.attemptDir, "worker.log")), "worker.log written on exit 0");
  const screen = readFileSync(join(f.attemptDir, "screen.txt"), "utf8");
  assert.ok(screen.includes("CLEAN_EXIT_AFTER_DONE"), "Attempt was allowed to exit cleanly within grace period");
});

test("Cloud Worker terminates hanging child process after GUILD_CLOUD_GRACE_MS and exits 0 with cloud-done.json", () => {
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
  assert.equal(isAlive(pid), false, "hanging child process was terminated");
});

test("GUILD_CLOUD_GRACE_MS=0 stops immediately once branch is confirmed on origin", () => {
  const f = fixture({
    extra: {
      GUILD_CLOUD_GRACE_MS: "0",
      GUILD_CLOUD_LIMIT_MS: "5000",
      FAKE_SKIP_COLOR: "1",
      FAKE_SKIP_TRUST: "1",
    },
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(f.attemptDir, "cloud-done.json")), "cloud-done.json written");
});
