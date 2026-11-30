/**
 * Cloud Worker progress tracking and checkpoint tests (adapters/agy/cloud-worker.ts; Ticket C3.2; ADR 0010).
 * Tests progress polling, cloud-progress.json, checkpoint stops (exit 4), and process cleanup.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fixture, runCloudWorker } from "../agy-cloud-fixture.ts";
import { runSync, test } from "../harness.ts";

test("cloud worker that never pushes exits 4 with no new commit for 2 checkpoints and cleans up process", () => {
  const f = fixture({
    extra: {
      GUILD_CLOUD_POLL_MS: "25",
      GUILD_CLOUD_CHECK_MS: "50",
      GUILD_CLOUD_LIMIT_MS: "2000",
    },
    customAgyBody: `
      node -e '
        const fs = require("node:fs");
        const path = require("node:path");
        const recordDir = process.env.FAKE_RECORD_DIR || "";
        if (recordDir) fs.writeFileSync(path.join(recordDir, "pid.txt"), String(process.pid));
        setInterval(() => {}, 1000);
      '
    `,
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 4, r.stderr);

  const stopPath = join(f.attemptDir, "cloud-stop.txt");
  assert.ok(existsSync(stopPath), "cloud-stop.txt exists");
  assert.equal(readFileSync(stopPath, "utf8").trim(), "no new commit for 2 checkpoints");

  const progressPath = join(f.attemptDir, "cloud-progress.json");
  assert.ok(existsSync(progressPath), "cloud-progress.json exists");
  type ProgressRecord = { startedAt: string; pushes: number; lastSha?: string };
  const progress = JSON.parse(readFileSync(progressPath, "utf8")) as ProgressRecord;
  assert.equal(progress.pushes, 0);

  const screenPath = join(f.attemptDir, "screen.txt");
  assert.ok(existsSync(screenPath), "screen.txt exists");

  const pidFile = join(f.record, "pid.txt");
  assert.ok(existsSync(pidFile), "fake agy recorded pid");
  const pid = Number(readFileSync(pidFile, "utf8").trim());
  let alive = true;
  try {
    process.kill(pid, 0);
  } catch {
    alive = false;
  }
  assert.equal(alive, false, "no fake process alive after checkpoint stop");
});

test("cloud worker that pushes non-guild branch exits 4 with pushed another branch reason", () => {
  const f = fixture({
    extra: {
      GUILD_CLOUD_POLL_MS: "25",
      GUILD_CLOUD_CHECK_MS: "500",
      GUILD_CLOUD_LIMIT_MS: "5000",
    },
    customAgyBody: `
      node -e '
        const { execSync } = require("node:child_process");
        const fs = require("node:fs");
        const path = require("node:path");
        const recordDir = process.env.FAKE_RECORD_DIR || "";
        if (recordDir) fs.writeFileSync(path.join(recordDir, "pid.txt"), String(process.pid));
        const dir = process.env.GUILD_PROJECT_DIR;
        const gitCmd = dir ? "git -C " + dir : "git";
        execSync(gitCmd + " push origin HEAD:refs/heads/feature/x", { stdio: "ignore" });
        setInterval(() => {}, 1000);
      '
    `,
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 4, r.stderr);

  const stopPath = join(f.attemptDir, "cloud-stop.txt");
  assert.ok(existsSync(stopPath), "cloud-stop.txt exists");
  assert.equal(readFileSync(stopPath, "utf8").trim(), "pushed another branch: feature/x");

  const pidFile = join(f.record, "pid.txt");
  assert.ok(existsSync(pidFile), "fake agy recorded pid");
  const pid = Number(readFileSync(pidFile, "utf8").trim());
  let alive = true;
  try {
    process.kill(pid, 0);
  } catch {
    alive = false;
  }
  assert.equal(alive, false, "no fake process alive after stop");
});

test("cloud worker that pushes guild/C9 is not stopped for it", () => {
  const f = fixture({
    extra: {
      GUILD_CLOUD_POLL_MS: "25",
      GUILD_CLOUD_CHECK_MS: "5000",
      GUILD_CLOUD_LIMIT_MS: "8000",
    },
    customAgyBody: `
      node -e '
        const { execSync } = require("node:child_process");
        const dir = process.env.GUILD_PROJECT_DIR;
        const gitCmd = dir ? "git -C " + dir : "git";
        execSync(gitCmd + " push origin HEAD:refs/heads/guild/C9", { stdio: "ignore" });
        execSync(gitCmd + " push origin HEAD:refs/heads/guild/H-02", { stdio: "ignore" });
        process.stdout.write("prompt GUILD-DONE\\n\\nGUILD-DONE\\n");
        setTimeout(() => {}, 10000);
      '
    `,
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!existsSync(join(f.attemptDir, "cloud-stop.txt")), "cloud-stop.txt was not written");

  const donePath = join(f.attemptDir, "cloud-done.json");
  assert.ok(existsSync(donePath), "cloud-done.json was written");
});

test("cloud worker that pushes 3 times before checkpoints exits 0 and records pushes: 3 in cloud-progress.json", () => {
  const f = fixture({
    extra: {
      GUILD_CLOUD_POLL_MS: "50",
      GUILD_CLOUD_CHECK_MS: "5000",
      GUILD_CLOUD_LIMIT_MS: "8000",
    },
    customAgyBody: `
      node -e '
        const { execSync } = require("node:child_process");
        const fs = require("node:fs");
        const path = require("node:path");
        const recordDir = process.env.FAKE_RECORD_DIR || "";
        if (recordDir) fs.writeFileSync(path.join(recordDir, "pid.txt"), String(process.pid));
        const dir = process.env.GUILD_PROJECT_DIR;
        const gitCmd = dir ? "git -C " + dir : "git";
        const gitEnv = { ...process.env, GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@b", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@b" };

        function push(msg) {
          execSync(gitCmd + " commit --allow-empty -m \\"" + msg + "\\"", { env: gitEnv, stdio: "ignore" });
          execSync(gitCmd + " push origin HEAD:refs/heads/guild/H-02", { env: gitEnv, stdio: "ignore" });
        }

        async function run() {
          process.stdout.write("prompt GUILD-DONE\\n");
          push("commit-1");
          await new Promise((r) => setTimeout(r, 500));
          push("commit-2");
          await new Promise((r) => setTimeout(r, 500));
          push("commit-3");
          await new Promise((r) => setTimeout(r, 40));
          process.stdout.write("\\nGUILD-DONE\\n");
          await new Promise((r) => setTimeout(r, 10000));
        }

        run();
      '
    `,
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);

  assert.ok(!existsSync(join(f.attemptDir, "cloud-stop.txt")), "cloud-stop.txt was not written");
  assert.ok(existsSync(join(f.attemptDir, "cloud-done.json")), "cloud-done.json was written");

  const progressPath = join(f.attemptDir, "cloud-progress.json");
  assert.ok(existsSync(progressPath), "cloud-progress.json was written");
  type ProgressRecord = { startedAt: string; pushes: number; lastSha?: string; lastPushAt?: string };
  const progress = JSON.parse(readFileSync(progressPath, "utf8")) as ProgressRecord;
  assert.equal(progress.pushes, 3);

  const originSha = runSync("git", ["--git-dir", f.origin, "rev-parse", "refs/heads/guild/H-02"], { encoding: "utf8" }).stdout.trim();
  assert.equal(progress.lastSha, originSha);
  assert.ok(typeof progress.lastPushAt === "string" && progress.lastPushAt.length > 0);

  const pidFile = join(f.record, "pid.txt");
  assert.ok(existsSync(pidFile), "fake agy recorded pid");
  const pid = Number(readFileSync(pidFile, "utf8").trim());
  let alive = true;
  try {
    process.kill(pid, 0);
  } catch {
    alive = false;
  }
  assert.equal(alive, false, "no fake process alive after finish");
});
