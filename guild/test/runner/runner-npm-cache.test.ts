/**
 * One npm cache per Project (the first real day: every Ticket and every Gate re-setup downloaded all packages again, and a stalled
 * download hung setup three times). npm checks each package against the lock file's checksum when it reads its cache, so the npm
 * cache is shared by every Ticket of a Project at `<state>/caches/<project>/npm` and never emptied; pip does not check, so its
 * cache stays the Ticket's own and the Gate still empties it before its re-setup. Only trusted steps (a Ticket's first setup) write
 * the shared npm cache: the Gate's steps run Worker-written code, so they get it read-only.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { passingChange, queue, setup, workerChanges, type Run } from "../runner-setup.ts";
import { oneAttempt, runBounded } from "../runner-box-helpers.ts";
import { test } from "../harness.ts";

/** A ./setup that records which caches it was given: a writable npm cache gets a mark; a read-only one that already holds an earlier setup's mark leaves `npm-read` in the pip cache. */
function cacheRecordingSetup(t: Run): void {
  t.fixture.write("setup", '#!/bin/sh\nset -eu\nmkdir -p "$npm_config_cache" "$PIP_CACHE_DIR"\nif [ -w "$npm_config_cache" ]; then echo run >> "$npm_config_cache/runs"; elif [ -s "$npm_config_cache/runs" ]; then echo read >> "$PIP_CACHE_DIR/npm-read"; fi\necho run >> "$PIP_CACHE_DIR/runs"\n');
  chmodSync(join(t.fixture.dir, "setup"), 0o755);
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "project setup");
}

/** How many runs a cache's mark file counts, 0 when there is none. */
function runsIn(dir: string): number {
  const file = join(dir, "runs");
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).length : 0;
}

test("the npm cache is the Project's and keeps the first setup of every Ticket's packages across Tickets, the Gate's re-setup only reads it; the pip cache stays the Ticket's and is emptied before the Gate's re-setup", async () => {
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
  assert.equal(runsIn(npm), 2, "only each Ticket's first setup wrote the Project's npm cache; the Gate's re-setup could not");
  for (const id of ["H-02", "H-03"]) {
    assert.equal(existsSync(join(t.state, "runs", id, "cache", "npm")), false, `${id} has no npm cache of its own`);
    assert.ok(existsSync(join(t.state, "runs", id, "cache", "pip", "npm-read")), `${id}'s Gate re-setup read the Project's npm cache`);
    assert.ok(runsIn(join(t.state, "runs", id, "cache", "pip")) <= 1, `${id}'s pip cache was emptied before the Gate's re-setup`);
  }
});
