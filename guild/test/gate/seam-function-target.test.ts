/**
 * Seam test for step0-runner-baseline.6 (#190):
 * Allows `seam-tests` on `red-on-base: yes` Tickets to target a specific new test function
 * inside an existing Python test file (e.g. `pytest tests/test_existing.py::test_new_bug`).
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runGuild, test } from "../harness.ts";
import { outcomes, runner, setup, workerChanges, type Run } from "../runner-setup.ts";

/** Commit an existing Python test file and a POSIX sh fake pytest runner to `main` and `origin/main`. */
function setupExistingPyTest(t: Run): void {
  t.fixture.write("tests/test_existing.py", "def test_old():\n    assert True\n");
  t.fixture.write(
    "tools/fake-pytest.sh",
    `#!/bin/sh
spec="$1"
file="\${spec%%::*}"
func="\${spec#*::}"
if [ "$file" = "$spec" ] || [ -z "$func" ]; then
  exit 1
fi
if ! grep -qE "^[[:space:]]*(async[[:space:]]+)?def[[:space:]]+$func[[:space:]]*\\(" "$file"; then
  echo "ERROR: not found: $spec" >&2
  exit 4
fi
if [ -f src/fix.py ]; then
  exit 0
fi
exit 1
`,
  );
  chmodSync(join(t.fixture.dir, "tools/fake-pytest.sh"), 0o755);
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "add existing test file and fake pytest");
  t.fixture.git("update-ref", "refs/remotes/origin/main", "HEAD");
}

/** Write a Ticket file targeting a seam test command and run `guild ticket add`. */
async function addTicket(t: Run, id: string, seamCmd: string) {
  const file = join(t.state, "tickets", "herald", `${id}.md`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    file,
    [
      "---",
      "project: herald",
      "role: builder",
      "playbook: feature",
      "model: gemini-4-hydrogen-low",
      "door: two-way",
      "red-on-base: yes",
      "seam-tests:",
      `  - ${seamCmd}`,
      "---",
      `# ${id}: Function target seam test`,
      "free text",
      "",
    ].join("\n"),
  );
  return runGuild(["ticket", "add", file], { env: t.env });
}

test("red-on-base accepts a new test function inside an existing file and passes the Gate", async () => {
  const t = setup();
  setupExistingPyTest(t);

  const add = await addTicket(t, "H-01", "sh tools/fake-pytest.sh tests/test_existing.py::test_new_bug");
  assert.equal(add.code, 0, add.stderr);

  workerChanges(
    t,
    {
      "tests/test_existing.py": "def test_old():\n    assert True\n\ndef test_new_bug():\n    assert True\n",
      "src/fix.py": "FIXED = True\n",
    },
    "H-01",
  );
  const run = await runner(t);
  assert.equal(run.code, 0, run.stderr);
  const outcome = outcomes(t).find((o) => o.ticket === "H-01");
  assert.ok(outcome, "expected outcome for H-01");
  assert.notEqual(outcome.state, "blocked", `expected H-01 not to be blocked: ${typeof outcome.reason === "string" ? outcome.reason : ""}`);
});

test("red-on-base refuses a test function target that already exists on origin/main", async () => {
  const t = setup();
  setupExistingPyTest(t);

  const add = await addTicket(t, "H-02", "sh tools/fake-pytest.sh tests/test_existing.py::test_old");
  assert.equal(add.code, 1);
  assert.match(add.stderr, /already exists at (?:origin\/)?main/);
});

test("nonexistent test function target fails Gate seam validation", async () => {
  const t = setup();
  setupExistingPyTest(t);

  const add = await addTicket(t, "H-03", "sh tools/fake-pytest.sh tests/test_existing.py::test_missing");
  assert.equal(add.code, 0, add.stderr);

  workerChanges(t, { "src/fix.py": "FIXED = True\n" }, "H-03");
  const run = await runner(t);
  assert.equal(run.code, 0, run.stderr);
  const outcome = outcomes(t).find((o) => o.ticket === "H-03");
  assert.ok(outcome, "expected outcome for H-03");
  assert.equal(outcome.state, "blocked");
  assert.match(typeof outcome.reason === "string" ? outcome.reason : "", /Seam tests/);
});
