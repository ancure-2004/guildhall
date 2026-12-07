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
