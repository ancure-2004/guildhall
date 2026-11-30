/**
 * A Project's `./setup` that fails with a network error is run once more after a wait before the Ticket is Blocked (P1.8, spec 0003 story 14).
 * Real bwrap and the Runner, against a fixture Project; the wait is GUILD_SETUP_RETRY_MS.
 */
import assert from "node:assert/strict";
import { chmodSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { queue, runner, setup, workerChanges, passingChange, type Run } from "../runner-setup.ts";
import { oneAttempt, passingWorker } from "../runner-box-helpers.ts";
import { test } from "../harness.ts";

/** Commit an executable ./setup to the fixture's main; with `count`, it appends a line to `runs` in the copy each time it runs (only for a Ticket that Blocks: the Gate rejects a file a later setup changes). */
function commitSetup(t: Run, body: string, count = true): void {
  t.fixture.write("setup", `#!/bin/sh\n${count ? "echo run >> runs\n" : ""}${body}`);
  chmodSync(join(t.fixture.dir, "setup"), 0o755);
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "project setup");
}

/** How many times ./setup ran in H-02's copy. */
function runs(t: Run): number {
  return readFileSync(join(t.projects, "herald--H-02", "runs"), "utf8").split("\n").filter((l) => l === "run").length;
}

/** A Ticket H-02 with a quick retry wait. */
async function ready(t: Run): Promise<void> {
  oneAttempt(t);
  t.env.GUILD_SETUP_RETRY_MS = "50";
  await queue(t, "H-02", "builder");
  passingWorker(t);
  workerChanges(t, passingChange, "H-02");
}

test("a setup that fails once with a network error is run again and the Ticket goes on", async () => {
  const t = setup();
  await ready(t);
  commitSetup(t, "if [ -f seen ]; then exit 0; fi\ntouch seen\necho 'npm error network request failed' >&2\nexit 1\n", false);
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
});

test("a setup that fails with another error Blocks the Ticket at once: it ran only once", async () => {
  const t = setup();
  await ready(t);
  t.env.GUILD_SETUP_RETRY_MS = "60000";
  commitSetup(t, "echo 'syntax error in the lockfile' >&2\nexit 1\n");
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /project setup failed: .*syntax error in the lockfile/);
  assert.doesNotMatch(r.stdout, /retried/);
  assert.equal(runs(t), 1);
});

test("a setup that fails with a network error twice Blocks the Ticket, and the reason says it was retried", async () => {
  const t = setup();
  await ready(t);
  commitSetup(t, "echo 'ECONNRESET while fetching' >&2\nexit 1\n");
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /project setup failed: .*ECONNRESET.*retried/);
  assert.equal(runs(t), 2);
});
