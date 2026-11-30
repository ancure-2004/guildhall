/**
 * `guild project check <name>` (spec 0003 story 15, P1.11): a throwaway clone of the Project's main, its ./setup and then its ./verify
 * run boxed as the Runner and the Gate run them, one line per step, the clone removed either way. Real bwrap, a fixture Project.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { runGuild, test } from "../harness.ts";
import { setup, type Run } from "../runner-setup.ts";

/** Commit an executable ./setup to the fixture's main. */
function commitSetup(t: Run, body: string): void {
  t.fixture.write("setup", body);
  chmodSync(join(t.fixture.dir, "setup"), 0o755);
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "project setup");
}

/** What is left in the project-checks folder of the test's state. */
function leftovers(t: Run): string[] {
  const dir = join(t.state, "project-checks");
  return existsSync(dir) ? readdirSync(dir) : [];
}

test("a Project whose setup and verify pass: both steps are named, the exit is 0 and no clone is left", async () => {
  const t = setup();
  commitSetup(t, "#!/bin/sh\ntouch set-up-ran\n");
  const r = await runGuild(["project", "check", "herald"], { env: t.env });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^setup: passed$/m);
  assert.match(r.stdout, /^verify: passed \(exit 0\)$/m);
  assert.deepEqual(leftovers(t), []);
});

test("a Project with no ./setup passes the setup step", async () => {
  const t = setup();
  const r = await runGuild(["project", "check", "herald"], { env: t.env });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^setup: passed/m);
});

test("a failing ./verify: exit 1, the verify line says FAILED with its exit, and the clone is gone", async () => {
  const t = setup();
  t.fixture.setVerifierExits(1);
  const r = await runGuild(["project", "check", "herald"], { env: t.env });
  assert.equal(r.code, 1);
  assert.match(r.stdout, /^setup: passed$/m);
  assert.match(r.stdout, /^verify: FAILED \(exit 1\)/m);
  assert.deepEqual(leftovers(t), []);
});

test("a failing ./setup: exit 1, setup is named with its output, verify is not run, and the clone is gone", async () => {
  const t = setup();
  commitSetup(t, "#!/bin/sh\necho no-such-tool-here\nexit 3\n");
  const r = await runGuild(["project", "check", "herald"], { env: t.env });
  assert.equal(r.code, 1);
  assert.match(r.stdout, /^setup: FAILED: .*no-such-tool-here/m);
  assert.doesNotMatch(r.stdout, /^verify:/m);
  assert.deepEqual(leftovers(t), []);
});

test("an unknown Project is refused in one line, and a Project with no ./verify too", async () => {
  const t = setup();
  const unknown = await runGuild(["project", "check", "nope"], { env: t.env });
  assert.equal(unknown.code, 1);
  assert.equal(unknown.stderr.trim().split("\n").length, 1);
  assert.match(unknown.stderr, /nope/);
  t.fixture.git("rm", "-q", "verify");
  t.fixture.git("commit", "-q", "-m", "drop verify");
  const none = await runGuild(["project", "check", "herald"], { env: t.env });
  assert.equal(none.code, 1);
  assert.equal(none.stderr.trim().split("\n").length, 1);
  assert.match(none.stderr, /no \.\/verify/);
  assert.deepEqual(leftovers(t), []);
});

test("guild --help lists project check", async () => {
  const t = setup();
  const r = await runGuild(["--help"], { env: t.env });
  assert.match(r.stdout, /^\s*project check/m);
});
