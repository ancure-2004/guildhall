/**
 * One npm cache per Project (the first real day: every Ticket and every Gate re-setup downloaded all packages again, and a stalled
 * download hung setup three times). npm checks each package against the lock file's checksum when it reads its cache, so the npm
 * cache is shared by every Ticket of a Project at `<state>/caches/<project>/npm` and never emptied; pip does not check, so its
 * cache stays the Ticket's own and the Gate still empties it before its re-setup.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { passingChange, queue, setup, workerChanges, type Run } from "./runner-setup.ts";
import { oneAttempt, runBounded } from "./runner-box-helpers.ts";
import { test } from "./harness.ts";

/** A ./setup that records which caches it was given and leaves a mark in each. */
function cacheRecordingSetup(t: Run): void {
  t.fixture.write("setup", '#!/bin/sh\nset -eu\nmkdir -p "$npm_config_cache" "$PIP_CACHE_DIR"\necho run >> "$npm_config_cache/runs"\necho run >> "$PIP_CACHE_DIR/runs"\n');
  chmodSync(join(t.fixture.dir, "setup"), 0o755);
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "project setup");
}

/** How many runs a cache's mark file counts, 0 when there is none. */
function runsIn(dir: string): number {
  const file = join(dir, "runs");
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).length : 0;
}

test("the npm cache is the Project's and keeps every setup's packages across Tickets; the pip cache stays the Ticket's and is emptied before the Gate's re-setup", async () => {
  const t = setup();
  oneAttempt(t);
  cacheRecordingSetup(t);
  await queue(t, "H-02");
  workerChanges(t, passingChange, "H-02");
  assert.ok((await runBounded(t)) !== undefined, "the first run ended");
  await queue(t, "H-03");
  workerChanges(t, passingChange, "H-03");
  assert.ok((await runBounded(t)) !== undefined, "the second run ended");

  const npm = join(t.state, "caches", "herald", "npm");
  assert.ok(runsIn(npm) >= 4, `every setup of both Tickets used the Project's npm cache (runs: ${runsIn(npm)})`);
  for (const id of ["H-02", "H-03"]) {
    assert.equal(existsSync(join(t.state, "runs", id, "cache", "npm")), false, `${id} has no npm cache of its own`);
    assert.ok(runsIn(join(t.state, "runs", id, "cache", "pip")) <= 1, `${id}'s pip cache was emptied before the Gate's re-setup`);
  }
});
