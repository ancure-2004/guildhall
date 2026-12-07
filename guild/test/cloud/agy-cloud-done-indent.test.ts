/** agy indents its replies, so the Worker's last line reads `  GUILD-DONE` (FACTS [PR]); the Cloud Adapter must still see it and finish. */
import assert from "node:assert/strict";
import { fixture, runCloudWorker } from "../agy-cloud-fixture.ts";
import { test } from "../harness.ts";

test("an indented GUILD-DONE line after the push is done: exit 0", () => {
  const f = fixture({
    extra: { GUILD_CLOUD_CHECK_MS: "5000", GUILD_CLOUD_LIMIT_MS: "8000" },
    customAgyBody: `
      node -e '
        const { execSync } = require("node:child_process");
        process.stdout.write("prompt GUILD-DONE\\n");
        execSync("git -C " + process.env.GUILD_PROJECT_DIR + " push origin HEAD:refs/heads/guild/H-02", { stdio: "ignore" });
        process.stdout.write("  FOUND (not fixed)\\n  - none\\n  GUILD-DONE\\n");
        setTimeout(() => {}, 10000);
      '
    `,
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);
});

test("a bare CR before GUILD-DONE after the push is done: exit 0", () => {
  const f = fixture({
    extra: { GUILD_CLOUD_CHECK_MS: "5000", GUILD_CLOUD_LIMIT_MS: "8000" },
    customAgyBody: `
      node -e '
        const { execSync } = require("node:child_process");
        process.stdout.write("prompt GUILD-DONE\\n");
        execSync("git -C " + process.env.GUILD_PROJECT_DIR + " push origin HEAD:refs/heads/guild/H-02", { stdio: "ignore" });
        process.stdout.write("working...\\r  GUILD-DONE\\r");
        setTimeout(() => {}, 10000);
      '
    `,
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);
});

test("GUILD-DONE split across lines by agy TUI Tip box redraw is still detected: exit 0", () => {
  const f = fixture({
    extra: { GUILD_CLOUD_CHECK_MS: "5000", GUILD_CLOUD_LIMIT_MS: "8000" },
    customAgyBody: `
      node -e '
        const { execSync } = require("node:child_process");
        process.stdout.write("prompt GUILD-DONE\\n");
        execSync("git -C " + process.env.GUILD_PROJECT_DIR + " push origin HEAD:refs/heads/guild/H-02", { stdio: "ignore" });
        process.stdout.write("  GUILD\\n└ Tip: Use @ to mention files and give the model more context.\\n\\n>\\n────────────────────\\n-DONE\\n");
        setTimeout(() => {}, 10000);
      '
    `,
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);
});

test("git commit message with GUILD-DONE on origin triggers exit 0 without screen GUILD-DONE", () => {
  const f = fixture({
    extra: { GUILD_CLOUD_POLL_MS: "50", GUILD_CLOUD_CHECK_MS: "5000", GUILD_CLOUD_LIMIT_MS: "8000" },
    customAgyBody: `
      git -C "$GUILD_PROJECT_DIR" -c user.name=t -c user.email=t@t commit --allow-empty -m "GUILD-DONE" >/dev/null 2>&1
      git -C "$GUILD_PROJECT_DIR" push origin HEAD:refs/heads/guild/H-02 >/dev/null 2>&1
      echo "working..."
      sleep 10
    `,
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);
});

test("idle-at-prompt with branch on origin triggers exit 0 after GUILD_CLOUD_IDLE_DONE_MS", () => {
  const f = fixture({
    extra: {
      GUILD_CLOUD_POLL_MS: "25",
      GUILD_CLOUD_CHECK_MS: "100",
      GUILD_CLOUD_IDLE_DONE_MS: "50",
      GUILD_CLOUD_LIMIT_MS: "5000",
    },
    customAgyBody: `
      node -e '
        const { execSync } = require("node:child_process");
        execSync("git -C " + process.env.GUILD_PROJECT_DIR + " push origin HEAD:refs/heads/guild/H-02", { stdio: "ignore" });
        process.stdout.write("All done.\\n? for shortcutsremote · Gemini 3.8 Flash · low\\n");
        setTimeout(() => {}, 10000);
      '
    `,
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);
});
