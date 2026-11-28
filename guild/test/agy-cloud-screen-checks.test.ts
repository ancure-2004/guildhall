/**
 * Cloud Worker screen check tests (adapters/agy/cloud-worker.ts; Ticket C3.5; ADR 0010).
 * Tests looping command detection and idle without GUILD-DONE detection from stripped screen.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fixture, runCloudWorker } from "./agy-cloud-fixture.ts";
import { test } from "./harness.ts";

test("cloud worker that repeats command 5 times exits 4 with same command repeated", () => {
  const f = fixture({
    extra: {
      GUILD_CLOUD_POLL_MS: "25",
      GUILD_CLOUD_CHECK_MS: "300",
      GUILD_CLOUD_LIMIT_MS: "4000",
    },
    customAgyBody: `
      node -e '
        process.stdout.write("● Running (npm test) (ctrl+o to expand)\\n".repeat(5));
        setInterval(() => {}, 1000);
      '
    `,
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 4, r.stderr);

  const stopPath = join(f.attemptDir, "cloud-stop.txt");
  assert.ok(existsSync(stopPath), "cloud-stop.txt exists");
  assert.equal(readFileSync(stopPath, "utf8").trim(), "same command repeated: npm test");
});

test("cloud worker that runs 4 different commands is not stopped for looping", () => {
  const f = fixture({
    extra: {
      GUILD_CLOUD_POLL_MS: "25",
      GUILD_CLOUD_CHECK_MS: "50",
      GUILD_CLOUD_LIMIT_MS: "2000",
    },
    customAgyBody: `
      node -e '
        process.stdout.write("● Running (git status) (ctrl+o to expand)\\n");
        process.stdout.write("● Running (git diff) (ctrl+o to expand)\\n");
        process.stdout.write("● Running (npm test) (ctrl+o to expand)\\n");
        process.stdout.write("● Running (ls) (ctrl+o to expand)\\n");
        setInterval(() => {}, 1000);
      '
    `,
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 4, r.stderr);

  const stopPath = join(f.attemptDir, "cloud-stop.txt");
  assert.ok(existsSync(stopPath), "cloud-stop.txt exists");
  assert.notEqual(readFileSync(stopPath, "utf8").trim(), "same command repeated: npm test");
  assert.equal(readFileSync(stopPath, "utf8").trim(), "no new commit for 2 checkpoints");
});

test("cloud worker that waits for input without GUILD-DONE exits 4 with idle reason", () => {
  const f = fixture({
    extra: {
      GUILD_CLOUD_POLL_MS: "25",
      GUILD_CLOUD_CHECK_MS: "200",
      GUILD_CLOUD_LIMIT_MS: "3000",
    },
    customAgyBody: `
      node -e '
        process.stdout.write("I have finished the inspection.\\nWhat should I do next?\\n");
        process.stdout.write("? for shortcutsremote · Gemini 3.8 Flash · low\\n");
        setInterval(() => {}, 1000);
      '
    `,
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 4, r.stderr);

  const stopPath = join(f.attemptDir, "cloud-stop.txt");
  assert.ok(existsSync(stopPath), "cloud-stop.txt exists");
  const stopReason = readFileSync(stopPath, "utf8").trim();
  assert.ok(stopReason.startsWith("idle without GUILD-DONE:"), `expected idle reason, got: ${stopReason}`);
  assert.ok(stopReason.includes("? for shortcutsremote · Gemini 3.8 Flash · low"), `expected footer in reason, got: ${stopReason}`);
});

test("cloud worker that keeps printing esc to cancel and new lines then pushes and says GUILD-DONE exits 0", () => {
  const f = fixture({
    extra: {
      GUILD_CLOUD_POLL_MS: "25",
      GUILD_CLOUD_CHECK_MS: "5000",
      GUILD_CLOUD_LIMIT_MS: "10000",
    },
    customAgyBody: `
      node -e '
        const { execSync } = require("node:child_process");
        const dir = process.env.GUILD_PROJECT_DIR;
        const gitCmd = dir ? "git -C " + dir : "git";

        async function run() {
          process.stdout.write("prompt GUILD-DONE\\n");
          for (let i = 0; i < 3; i++) {
            await new Promise((r) => setTimeout(r, 40));
            process.stdout.write("working step " + i + "\\nesc to cancel  remote · herald · gemini-3.8-flash\\n");
          }
          execSync(gitCmd + " push origin HEAD:refs/heads/guild/H-02", { stdio: "ignore" });
          process.stdout.write("\\nGUILD-DONE\\n");
          setTimeout(() => {}, 10000);
        }
        run();
      '
    `,
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!existsSync(join(f.attemptDir, "cloud-stop.txt")), "cloud-stop.txt was not written");
  assert.ok(existsSync(join(f.attemptDir, "cloud-done.json")), "cloud-done.json was written");
});
