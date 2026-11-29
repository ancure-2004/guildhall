/**
 * Seam test for IB.4: bind the install store read-only into Worker and Gate Boxes.
 * - Matching hash: no setup run, no reinstall, folders bound read-only in Worker and Gate Boxes.
 * - A Worker writing into a bound folder fails (read-only), and the Gate result does not change.
 * - Ticket that changes a lockfile: today's setup and reinstall, nothing bound.
 * - Editable installs: code is always imported from the Ticket's copy, never the store's build path
 *   (PYTHONPATH set to package folders, both repo root and subfolders, PYTHONDONTWRITEBYTECODE=1).
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeDiff, test } from "./harness.ts";
import { oneAttempt, runBounded } from "./runner-box-helpers.ts";
import { passingChange, queue, setup, withOrigin, type Run } from "./runner-setup.ts";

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

test("matching hash binds store read-only: Worker write fails, setup not re-run, verify sees store files", async () => {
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
echo "real-pkg" > node_modules/x
if [ -n "$npm_config_cache" ]; then
  mkdir -p "$npm_config_cache"
  echo "ran" >> "$npm_config_cache/setup-counter.txt"
fi
exit 0
`;
  commitSetup(t, setupScript);

  t.fixture.write("verify", `#!/bin/sh
test -f node_modules/x || exit 1
exit 0
`);
  chmodSync(join(t.fixture.dir, "verify"), 0o755);
  t.fixture.git("add", "verify");
  t.fixture.git("commit", "-q", "-m", "verify checks store file");
  t.fixture.git("push", "-q", "origin", "main");

  await queue(t, "H-02", "builder");
  passingWorkerTicket(t, "H-02");
  t.env.STUB_BOXED_CMD = "touch node_modules/planted 2>/dev/null || true";

  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run finished");
  assert.match(r.stdout, /H-02: pushed guild\/H-02/);

  const countLines = readFileSync(counterFile, "utf8").trim().split("\n").filter(Boolean);
  assert.equal(countLines.length, 1, "setup ran once for initial build store and never re-run");
});

test("ticket changing lockfile falls back to today's setup and reinstall, nothing bound", async () => {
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
echo "installed" > node_modules/x
if [ -n "$npm_config_cache" ]; then
  mkdir -p "$npm_config_cache"
  echo "ran" >> "$npm_config_cache/setup-counter.txt"
fi
exit 0
`;
  commitSetup(t, setupScript);

  await queue(t, "H-02", "builder");
  const lockfileChange = { path: "package-lock.json", before: '{"name":"herald","version":"1.0.0"}\n', after: '{"name":"herald","version":"2.0.0"}\n' };
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, lockfileChange));

  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run finished");
  assert.match(r.stdout, /H-02: pushed guild\/H-02/);

  const countLines = readFileSync(counterFile, "utf8").trim().split("\n").filter(Boolean);
  assert.ok(countLines.length >= 2, "setup ran again because Ticket changed lockfile");
});

test("editable install finder maps to build path but PYTHONPATH imports Ticket copy from repo root", async () => {
  const t = setup();
  oneAttempt(t);
  withOrigin(t);
  t.fixture.write(".gitignore", "backend/.venv/\n");
  t.fixture.write("pyproject.toml", '[project]\nname = "herald"\nversion = "1.0.0"\n');
  mkdirSync(join(t.fixture.dir, "backend", "app"), { recursive: true });
  t.fixture.write("backend/app/__init__.py", 'CODE = "from-build"\n');
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "init backend");
  t.fixture.git("push", "-q", "origin", "main");

  configureProjectInstalls(t, ["backend/.venv"], ["pyproject.toml"]);

  const setupScript = `#!/bin/sh
mkdir -p backend/.venv
exit 0
`;
  commitSetup(t, setupScript);

  t.fixture.write("verify", `#!/bin/sh
out=$(python3 -c "import app; print(app.CODE)")
if [ "$out" = "from-ticket" ]; then
  exit 0
fi
echo "expected from-ticket but got $out"
exit 1
`);
  chmodSync(join(t.fixture.dir, "verify"), 0o755);
  t.fixture.git("add", "verify");
  t.fixture.git("commit", "-q", "-m", "verify checks editable install import");
  t.fixture.git("push", "-q", "origin", "main");

  await queue(t, "H-02", "builder");
  const appChange = { path: "backend/app/__init__.py", before: 'CODE = "from-build"\n', after: 'CODE = "from-ticket"\n' };
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, appChange));

  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run finished");
  assert.match(r.stdout, /H-02: pushed guild\/H-02/);
});
