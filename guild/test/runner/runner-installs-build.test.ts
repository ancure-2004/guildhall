/**
 * Seam test for IB.3: build a Project's install store for a missing hash, once.
 * A Project whose settings configure `installs` and `lockfiles` builds its store under
 * $GUILD_STATE/installs/<project>/<hash> when missing:
 * - Built once per hash: two queued Tickets on one hash build the store once.
 * - Failed build leaves no <hash> folder: Tickets fall back to today's setup.
 * - Build clone lives at a fixed build path: written into <hash>/build-path.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeDiff, test } from "../harness.ts";
import { oneAttempt, runBounded } from "../runner-box-helpers.ts";
import { passingChange, queue, setup, withOrigin, type Run } from "../runner-setup.ts";

/** Set up Project settings for herald with given installs and lockfiles. */
function configureProjectInstalls(t: Run, installs: string[], lockfiles: string[]): void {
  const file = join(t.state, "projects", "herald.json");
  mkdirSync(join(t.state, "projects"), { recursive: true });
  writeFileSync(file, JSON.stringify({ installs, lockfiles }));
}

/** Commit an executable ./setup to the fixture's main branch and push to origin. */
function commitSetup(t: Run, body: string): void {
  t.fixture.write("setup", body);
  chmodSync(join(t.fixture.dir, "setup"), 0o755);
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "project setup");
  t.fixture.git("push", "-q", "origin", "main");
}

/** Provide a passing diff for a specific ticket id. */
function passingWorkerTicket(t: Run, ticket: string): void {
  writeFileSync(join(t.diffs, `${ticket}.attempt-1.diff`), makeDiff(t.fixture, passingChange));
}

test("builds install store once for missing hash: counter stays 1 and build-path is saved", async () => {
  const t = setup();
  oneAttempt(t);
  withOrigin(t);
  t.fixture.write(".gitignore", "node_modules/\n");
  t.fixture.write("package-lock.json", '{"name":"herald","version":"1.0.0"}\n');
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "add lockfile and gitignore");
  t.fixture.git("push", "-q", "origin", "main");

  configureProjectInstalls(t, ["node_modules"], ["package-lock.json"]);

  const counterFile = join(t.state, "caches", "herald", "npm", "setup-counter.txt");
  const setupScript = `#!/bin/sh
mkdir -p node_modules
echo "installed" > node_modules/pkg.txt
if [ -n "$npm_config_cache" ]; then
  mkdir -p "$npm_config_cache"
  echo "ran" >> "$npm_config_cache/setup-counter.txt"
fi
exit 0
`;
  commitSetup(t, setupScript);

  await queue(t, "H-02", "builder");
  await queue(t, "H-03", "builder");
  passingWorkerTicket(t, "H-02");
  passingWorkerTicket(t, "H-03");

  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run finished");
  assert.match(r.stdout, /H-02: pushed feat\/add-a-constant-h-02/);
  assert.match(r.stdout, /H-03: pushed feat\/add-a-constant-h-03/);

  assert.ok(existsSync(counterFile), "counter file exists");
  const countLines = readFileSync(counterFile, "utf8").trim().split("\n").filter(Boolean);
  assert.equal(countLines.length, 1, "setup ran only once for the shared install store");

  const installsDir = join(t.state, "installs", "herald");
  assert.ok(existsSync(installsDir), "installs folder created under state");
  const hashes = readdirSync(installsDir).filter((d) => !d.startsWith(".") && !d.endsWith(".building") && !d.startsWith("build-"));
  assert.equal(hashes.length, 1, "one hash folder exists");
  const hash = hashes[0];
  assert.ok(existsSync(join(installsDir, hash, ".complete")), ".complete exists");
  assert.ok(existsSync(join(installsDir, hash, "build-path")), "build-path file exists");
  assert.ok(existsSync(join(installsDir, hash, "node_modules", "pkg.txt")), "installed folder moved to store");
});

test("failed build leaves no <hash> folder and tickets fall back to normal setup", async () => {
  const t = setup();
  oneAttempt(t);
  withOrigin(t);
  t.fixture.write(".gitignore", "node_modules/\n");
  t.fixture.write("package-lock.json", '{"name":"herald","version":"1.0.0"}\n');
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "add lockfile and gitignore");
  t.fixture.git("push", "-q", "origin", "main");

  configureProjectInstalls(t, ["node_modules"], ["package-lock.json"]);

  const setupScript = `#!/bin/sh
if [ -f fail-store ]; then
  exit 1
fi
mkdir -p node_modules
echo "installed" > node_modules/pkg.txt
exit 0
`;
  commitSetup(t, setupScript);

  const failFile = join(t.fixture.dir, "fail-store");
  writeFileSync(failFile, "");
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "add fail flag");
  t.fixture.git("push", "-q", "origin", "main");

  await queue(t, "H-02", "builder");
  passingWorkerTicket(t, "H-02");

  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run finished");
  assert.match(r.stdout, /H-02: blocked - project setup failed:/);

  const installsDir = join(t.state, "installs", "herald");
  if (existsSync(installsDir)) {
    const hashes = readdirSync(installsDir).filter((d) => !d.startsWith(".") && !d.endsWith(".building") && !d.startsWith("build-"));
    assert.equal(hashes.length, 0, "no hash folder left behind on failed build");
  }
});
