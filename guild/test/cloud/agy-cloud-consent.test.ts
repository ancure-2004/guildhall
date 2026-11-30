/**
 * The Cloud Adapter opts out on agy's data-sharing consent page (FACTS [PR]; the Master's choice, 2026-11-28): the page shows
 * "[x] Yes, I agree … Interactions data" ticked, Space toggles the box (redrawing ` ]` or `x]`), Tab and Right move the focus to Done,
 * and Enter confirms. The Adapter must confirm only with the box unticked.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fixture, runCloudWorker } from "../agy-cloud-fixture.ts";
import { test } from "../harness.ts";

/** A fake agy showing the consent page; `ignoreFirstSpace` makes it drop the first Space, as a slow redraw might. Records "opted-out" or "opted-in" on Done. */
const consentAgy = (ignoreFirstSpace: boolean): string => `
  node -e '
    const { execSync } = require("node:child_process");
    const fs = require("node:fs");
    const path = require("node:path");
    if (process.stdin.setRawMode) process.stdin.setRawMode(true);
    let ticked = true, focus = "box", skip = ${ignoreFirstSpace};
    process.stdout.write("Terms of Service & Data Use\\n  > [x] Yes, I agree to help improve Antigravity CLI by allowing\\n  Google to collect and use my Interactions data,\\n[Previous]      [Done]\\nToggle\\n");
    process.stdin.on("data", (c) => {
      const k = c.toString();
      if (k === " " && focus === "box") { if (skip) { skip = false; return; } ticked = !ticked; process.stdout.write("\\x1b[9;6H" + (ticked ? "x" : " ") + "]"); }
      else if (k === "\\t") { focus = "previous"; process.stdout.write("    >  Previous Confirm"); }
      else if (k === "\\x1b[C" && focus === "previous") { focus = "done"; process.stdout.write("  [Previous]    >  Done "); }
      else if (k === "\\r" && focus === "done") {
        fs.writeFileSync(path.join(process.env.FAKE_RECORD_DIR, "consent.txt"), ticked ? "opted-in" : "opted-out");
        process.stdout.write("\\nprompt GUILD-DONE\\n");
        execSync("git -C " + process.env.GUILD_PROJECT_DIR + " push origin HEAD:refs/heads/guild/H-02", { stdio: "ignore" });
        process.stdout.write("\\nGUILD-DONE\\n");
      } else if (k === "\\r") { fs.writeFileSync(path.join(process.env.FAKE_RECORD_DIR, "consent.txt"), "enter-not-on-done"); }
    });
    setTimeout(() => {}, 20000);
  '
`;

for (const [name, ignoreFirstSpace] of [["the first Space toggles", false], ["the first Space is lost", true]] as const) {
  test(`consent page, ${name}: the Adapter unticks the box, moves to Done and confirms only then (opted out), then finishes`, () => {
    const f = fixture({ extra: { GUILD_CLOUD_CHECK_MS: "5000", GUILD_CLOUD_LIMIT_MS: "15000" }, customAgyBody: consentAgy(ignoreFirstSpace) });
    const r = runCloudWorker(f);
    const consent = join(f.record, "consent.txt");
    assert.ok(existsSync(consent), `the consent page was never confirmed: ${r.stderr}`);
    assert.equal(readFileSync(consent, "utf8"), "opted-out");
    assert.equal(r.status, 0, r.stderr);
  });
}
