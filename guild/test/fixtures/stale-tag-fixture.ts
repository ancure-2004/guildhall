/**
 * For processes.test.ts: a process that exits while two children it started are still running. Each child is
 * `sh -c 'sleep 1; touch <name>.done'` with a stale tag, which the sweep must leave alone: "old" carries the
 * tag an earlier run of this same pid left (no nonce), "other-nonce" carries this pid with another run's nonce.
 * STALE_FIXTURE_DIR gets the .done files of the children that were not stopped.
 */
import { spawn } from "node:child_process";
import { join } from "node:path";
import "../processes.ts";

const dir = process.env.STALE_FIXTURE_DIR ?? "";
const tags: Record<string, string> = {
  old: `${process.pid}:1:abcdef`,
  "other-nonce": `ffffffffffff:${process.pid}:1:abcdef`,
};
for (const [name, tag] of Object.entries(tags)) {
  spawn("sh", ["-c", `sleep 1; touch '${join(dir, `${name}.done`)}'`], {
    stdio: "ignore",
    env: { ...process.env, HARNESS_TEST_TAG: tag },
  }).unref();
}
