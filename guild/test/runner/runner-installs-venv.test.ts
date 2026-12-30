/**
 * A venv's console scripts start with `#!<build clone>/backend/.venv/bin/python3` (FACTS [IB]), so the store must stay visible at its
 * build path in every Box. Found on the first real run (2026-11-29): a bind of the Ticket's `backend/` over the build clone's `backend/`
 * hid the venv there, and every Seam test failed with exit 127 ("bad interpreter").
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeDiff, test } from "../harness.ts";
import { oneAttempt, runBounded } from "../runner-box-helpers.ts";
import { passingChange, queue, setup, withOrigin, type Run } from "../runner-setup.ts";

/** Commit a file to the fixture's main branch and push it to origin. */
function commitFile(t: Run, path: string, body: string, executable = false): void {
  t.fixture.write(path, body);
  if (executable) chmodSync(join(t.fixture.dir, path), 0o755);
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", `add ${path}`);
  t.fixture.git("push", "-q", "origin", "main");
}

test("a venv script whose first line names the build path still runs in the Gate when the Ticket's copy has a backend folder", async () => {
  const t = setup();
  oneAttempt(t);
  withOrigin(t);
  commitFile(t, ".gitignore", "backend/.venv/\n");
  commitFile(t, "backend/requirements.lock", "tool==1\n");
  commitFile(t, "backend/app.py", "VALUE = 1\n");
  commitFile(t, "setup", `#!/bin/sh
set -e
mkdir -p backend/.venv/bin
cp /bin/sh backend/.venv/bin/realsh
printf '#!%s/backend/.venv/bin/realsh\\necho venv-tool-ran\\n' "$PWD" > backend/.venv/bin/tool
chmod +x backend/.venv/bin/tool
`, true);
  commitFile(t, "verify", `#!/bin/sh
backend/.venv/bin/tool || exit 1
`, true);
  t.fixture.baseSha = t.fixture.git("rev-parse", "HEAD");

  mkdirSync(join(t.state, "projects"), { recursive: true });
  writeFileSync(join(t.state, "projects", "herald.json"), JSON.stringify({ installs: ["backend/.venv"], lockfiles: ["backend/requirements.lock"] }));

  await queue(t, "H-02", "builder");
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, passingChange));

  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run finished");
  assert.match(r.stdout, /H-02: pushed feat\/add-a-constant-h-02/, r.stdout);
  assert.doesNotMatch(r.stdout, /exit 12[67]|bad interpreter/);
});

test("PYTHONPATH uses configured pythonPaths from Project settings rather than a hard-coded backend folder", async () => {
  const t = setup();
  oneAttempt(t);
  withOrigin(t);
  commitFile(t, ".gitignore", "api/.venv/\n");
  commitFile(t, "api/requirements.lock", "tool==1\n");
  commitFile(t, "api/app.py", "VALUE = 1\n");
  commitFile(t, "backend/unused.py", "VALUE = 0\n");
  commitFile(t, "setup", `#!/bin/sh
set -e
mkdir -p api/.venv/bin
`, true);
  commitFile(t, "verify", `#!/bin/sh
case ":$PYTHONPATH:" in
  *:"$PWD/api":*) ;;
  *) echo "missing api in PYTHONPATH=$PYTHONPATH"; exit 1 ;;
esac
case ":$PYTHONPATH:" in
  *:"$PWD/backend":*) echo "unexpected backend in PYTHONPATH=$PYTHONPATH"; exit 1 ;;
esac
`, true);
  t.fixture.baseSha = t.fixture.git("rev-parse", "HEAD");

  mkdirSync(join(t.state, "projects"), { recursive: true });
  writeFileSync(
    join(t.state, "projects", "herald.json"),
    JSON.stringify({ installs: ["api/.venv"], lockfiles: ["api/requirements.lock"], pythonPaths: ["api"] }),
  );

  await queue(t, "H-03", "builder");
  writeFileSync(join(t.diffs, "H-03.attempt-1.diff"), makeDiff(t.fixture, passingChange));

  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run finished");
  assert.match(r.stdout, /H-03: pushed feat\/add-a-constant-h-03/, r.stdout);
});
