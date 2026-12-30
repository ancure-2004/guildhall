/**
 * Seam test for IB.4: bind the install store read-only into Worker and Gate Boxes.
 * - Matching hash: no setup run, no reinstall, folders bound read-only in Worker and Gate Boxes.
 * - A Worker writing into a bound folder fails (read-only), and the Gate result does not change.
 * - Ticket that changes a lockfile: today's setup and reinstall, nothing bound.
 * - Editable installs: code is always imported from the Ticket's copy, never the store's build path
 *   (PYTHONPATH set to package folders, both repo root and subfolders, PYTHONDONTWRITEBYTECODE=1).
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeDiff, test } from "../harness.ts";
import { oneAttempt, runBounded } from "../runner-box-helpers.ts";
import { passingChange, queue, setup, withOrigin, type Run } from "../runner-setup.ts";

/** Set up Project settings for herald with given installs, lockfiles, and optional pythonPaths. */
function configureProjectInstalls(t: Run, installs: string[], lockfiles: string[], pythonPaths?: string[]): void {
  const file = join(t.state, "projects", "herald.json");
  mkdirSync(join(t.state, "projects"), { recursive: true });
  writeFileSync(file, JSON.stringify({ installs, lockfiles, ...(pythonPaths ? { pythonPaths } : {}) }));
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
  t.fixture.write(".gitignore", "node_modules/\nplant.log\n");
  t.fixture.write("package-lock.json", '{"name":"herald","version":"1.0.0"}\n');
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "add lockfile and gitignore");
  t.fixture.git("push", "-q", "origin", "main");
  t.fixture.baseSha = t.fixture.git("rev-parse", "HEAD");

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
  t.env.STUB_BOXED_CMD = "if touch node_modules/planted 2>/dev/null; then echo planted-ok; else echo planted-refused; fi";

  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run finished");
  assert.match(r.stdout, /H-02: pushed feat\/add-a-constant-h-02/);

  const workerLog = readFileSync(join(t.state, "runs", "H-02", "attempt-1", "worker.log"), "utf8");
  assert.match(workerLog, /planted-refused/, `the Worker's write into the bound store was refused; worker.log: ${workerLog.slice(-400)}`);
  assert.doesNotMatch(workerLog, /planted-ok/);

  const installsDir = join(t.state, "installs", "herald");
  const hashes = existsSync(installsDir) ? readdirSync(installsDir).filter((d) => !d.endsWith(".building") && !d.startsWith("build-") && !d.endsWith(".lock")) : [];
  assert.ok(hashes.length > 0, "install hash folder exists");
  assert.equal(existsSync(join(installsDir, hashes[0], "node_modules", "planted")), false, "store folder has no planted file");

  const countLines = readFileSync(counterFile, "utf8").trim().split("\n").filter(Boolean);
  assert.equal(countLines.length, 1, "setup ran once for initial build store and never re-run");
});

test("ticket changing lockfile falls back to today's setup and reinstall, nothing bound", async () => {
  const t = setup();
  oneAttempt(t);
  withOrigin(t);
  t.fixture.write(".gitignore", "node_modules/\nplant.log\n");
  t.fixture.write("package-lock.json", '{"name":"herald","version":"1.0.0"}\n');
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "add lockfile and gitignore");
  t.fixture.git("push", "-q", "origin", "main");
  t.fixture.baseSha = t.fixture.git("rev-parse", "HEAD");

  configureProjectInstalls(t, ["node_modules"], ["package-lock.json"]);

  const setupScript = `#!/bin/sh
mkdir -p "$PIP_CACHE_DIR" node_modules
echo "installed" > node_modules/x
echo "ran" >> "$PIP_CACHE_DIR/setup-counter.txt"
exit 0
`;
  commitSetup(t, setupScript);

  t.fixture.write("verify", `#!/bin/sh
test -f node_modules/x || exit 1
exit 0
`);
  chmodSync(join(t.fixture.dir, "verify"), 0o755);
  t.fixture.git("add", "verify");
  t.fixture.git("commit", "-q", "-m", "verify checks installed");
  t.fixture.git("push", "-q", "origin", "main");

  await queue(t, "H-02", "builder");
  const diff = makeDiff(t.fixture, { "package-lock.json": '{"name":"herald","version":"2.0.0"}\n' });
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), diff);

  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run finished");
  assert.match(r.stdout, /H-02: pushed feat\/add-a-constant-h-02/);

  const reinstallCounter = join(t.state, "runs", "H-02", "cache", "pip", "setup-counter.txt");
  assert.ok(existsSync(reinstallCounter), "reinstall ran setup in the Ticket copy");
  const countLines = readFileSync(reinstallCounter, "utf8").trim().split("\n").filter(Boolean);
  assert.equal(countLines.length, 1, "reinstall ran setup once in ticket copy");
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

  configureProjectInstalls(t, ["backend/.venv"], ["pyproject.toml"], ["backend"]);

  const setupScript = `#!/bin/sh
mkdir -p backend/.venv/lib/python/site-packages
cat << 'EOF' > backend/.venv/lib/python/site-packages/app.pth
$(pwd)/backend
EOF
cat << 'EOF' > backend/.venv/lib/python/site-packages/finder.py
import sys
# simulate editable install finder mapped to build path
EOF
exit 0
`;
  commitSetup(t, setupScript);

  t.fixture.write("verify", `#!/bin/sh
out=$(python3 -c "
import sys
# if app was installed to point to build path, sys.path has build path
import app
print(app.CODE)
" 2>&1)
st=$?
if [ -n "$VERIFY_EVIDENCE_DIR" ]; then
  echo "status: $st out: $out pythonpath: $PYTHONPATH" > "$VERIFY_EVIDENCE_DIR/debug.txt"
fi
if [ $st -eq 0 ] && [ "$out" = "from-ticket" ]; then
  exit 0
fi
echo "verify failed: status $st, output: $out" >&2
exit 1
`);
  chmodSync(join(t.fixture.dir, "verify"), 0o755);
  t.fixture.git("add", "verify");
  t.fixture.git("commit", "-q", "-m", "verify checks editable install import");
  t.fixture.git("push", "-q", "origin", "main");

  await queue(t, "H-02", "builder");
  const diff = makeDiff(t.fixture, { "backend/app/__init__.py": 'CODE = "from-ticket"\n' });
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), diff);

  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run finished");
  assert.match(r.stdout, /H-02: pushed feat\/add-a-constant-h-02/);
});
