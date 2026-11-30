/**
 * A boxed setup that prints nothing for the quiet limit is stopped and counts as a network failure, so it is retried once (F1).
 * Real bwrap and the Runner against a fixture Project; the limit is GUILD_SETUP_QUIET_MS, the retry wait GUILD_SETUP_RETRY_MS.
 */
import assert from "node:assert/strict";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { queue, runner, setup, workerChanges, passingChange, type Run } from "../runner-setup.ts";
import { oneAttempt, passingWorker } from "../runner-box-helpers.ts";
import { test } from "../harness.ts";

/** Commit an executable ./setup to the fixture's main. */
function commitSetup(t: Run, body: string): void {
  t.fixture.write("setup", `#!/bin/sh\n${body}`);
  chmodSync(join(t.fixture.dir, "setup"), 0o755);
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "project setup");
}

/** A Ticket H-02 with a short quiet limit and retry wait. */
async function ready(t: Run): Promise<void> {
  oneAttempt(t);
  t.env.GUILD_SETUP_RETRY_MS = "50";
  t.env.GUILD_SETUP_QUIET_MS = "700";
  await queue(t, "H-02", "builder");
  passingWorker(t);
  workerChanges(t, passingChange, "H-02");
}

test("a setup that goes quiet once is stopped and run again, and the Ticket goes on", async () => {
  const t = setup();
  await ready(t);
  commitSetup(t, "if [ -f seen ]; then exit 0; fi\ntouch seen\nsleep 30\n");
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
});

test("a setup that goes quiet twice Blocks the Ticket, naming the quiet stop and the retry", async () => {
  const t = setup();
  await ready(t);
  commitSetup(t, "sleep 30\n");
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /project setup failed: .*printed nothing for .* \(stopped\).*retried once/);
});

test("a setup that keeps printing is not stopped, however long it takes", async () => {
  const t = setup();
  await ready(t);
  commitSetup(t, "for i in 1 2 3 4 5; do echo working; sleep 0.4; done\n");
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
});
