/**
 * Stopping a Cloud Worker stops its remote agent too (FACTS [PR]): killing the local agy client left the agent on the vendor's machine
 * working and pushing. Before it closes the client at a checkpoint stop or the time limit, the Cloud Adapter presses Esc ("esc to cancel"
 * in agy's footer) and waits a moment.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fixture, runCloudWorker } from "../agy-cloud-fixture.ts";
import { test } from "../harness.ts";

/** A fake agy that never pushes and writes esc.received when it is sent an Esc. */
const IDLE_AGY = `
  node -e '
    const fs = require("node:fs");
    const path = require("node:path");
    if (process.stdin.setRawMode) process.stdin.setRawMode(true);
    process.stdin.on("data", (c) => { if (c.toString().includes("\\x1b")) fs.writeFileSync(path.join(process.env.FAKE_RECORD_DIR, "esc.received"), "yes"); });
    process.stdout.write("working\\n");
    setInterval(() => {}, 1000);
  '
`;

for (const [why, extra, code] of [
  ["a checkpoint stop", { GUILD_CLOUD_POLL_MS: "25", GUILD_CLOUD_CHECK_MS: "300", GUILD_CLOUD_LIMIT_MS: "8000" }, 4],
  ["the time limit", { GUILD_CLOUD_LIMIT_MS: "800" }, 3],
] as const) {
  test(`${why} presses Esc to cancel the remote agent before it closes the client`, () => {
    const f = fixture({ extra: { ...extra, GUILD_CLOUD_ESC_MS: "300" }, customAgyBody: IDLE_AGY });
    const r = runCloudWorker(f);
    assert.equal(r.status, code, r.stderr);
    assert.ok(existsSync(join(f.record, "esc.received")), "the fake agy was sent Esc before it was stopped");
  });
}
