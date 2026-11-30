/**
 * The Cloud Adapter gets a Cloud Worker past agy's first-run welcome screens (adapters/agy/cloud-worker.ts; FACTS [PR]): inside the Box agy
 * shows "Welcome to Antigravity CLI! Choose your color scheme … [Next] … enter Confirm" pages, each waiting for Enter.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fixture, runCloudWorker } from "../agy-cloud-fixture.ts";
import { test } from "../harness.ts";

test("two welcome pages, each answered with Enter, then the Worker pushes and says GUILD-DONE: exit 0", () => {
  const f = fixture({
    extra: { GUILD_CLOUD_CHECK_MS: "5000", GUILD_CLOUD_LIMIT_MS: "10000" },
    customAgyBody: `
      node -e '
        const { execSync } = require("node:child_process");
        const fs = require("node:fs");
        const path = require("node:path");
        if (process.stdin.setRawMode) process.stdin.setRawMode(true);
        const page = (title) => process.stdout.write("Welcome to Antigravity CLI!\\n" + title + "\\n  > terminal\\n    dark\\n[Next]\\n  ↑/↓ Navigate · enter Confirm\\n");
        const enter = () => new Promise((done) => { const on = (c) => { if (/[\\r\\n]/.test(c.toString())) { process.stdin.removeListener("data", on); done(); } }; process.stdin.on("data", on); });
        (async () => {
          page("Choose your color scheme:");
          await enter();
          page("Choose your editor:");
          await enter();
          fs.writeFileSync(path.join(process.env.FAKE_RECORD_DIR, "welcome.done"), "ok");
          process.stdout.write("prompt GUILD-DONE\\n");
          execSync("git -C " + process.env.GUILD_PROJECT_DIR + " push origin HEAD:refs/heads/guild/H-02", { stdio: "ignore" });
          process.stdout.write("\\nGUILD-DONE\\n");
          setTimeout(() => {}, 10000);
        })();
      '
    `,
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(f.record, "welcome.done")), "both welcome pages were answered");
  assert.ok(readFileSync(join(f.attemptDir, "cloud-done.json"), "utf8").includes("guild/H-02"));
});
