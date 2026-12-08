import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, makeDiff } from "../harness.ts";
import { outcomes, queue, runner, setup, type Run } from "../runner-setup.ts";

/**
 * The listed suppressions and skipped tests (ticket 05), spelled out here rather than read from the
 * Gate: a line that contains the text, and the label the reason must name.
 */
const PATTERNS: Array<[text: string, label: string]> = [
  ["noqa", "noqa"],
  ["type: ignore", "type: ignore"],
  ["eslint-disable", "eslint-disable"],
  ["@ts-ignore", "@ts-ignore"],
  ["@ts-expect-error", "@ts-expect-error"],
  ["@ts-nocheck", "@ts-nocheck"],
  ["biome-ignore", "biome-ignore"],
  ["pytest.skip", "pytest.skip"],
  ["pytest.mark.skip", "pytest.mark.skip"],
  ["pytest.mark.skipif", "pytest.mark.skipif"],
  ["xfail", "xfail"],
  ["t.skip(", "t.skip("],
  ["it.skip", "it.skip"],
  ["test.skip", "test.skip"],
  ["it.todo", "it.todo"],
  ["test.todo", "test.todo"],
  ["describe.skip", "describe.skip"],
  ["it.only.each(", "it.only"],
];

/** A pyproject.toml with a [tool.ruff] table and a dependency list. */
const PYPROJECT = `[project]\nname = "fixture"\ndependencies = ["requests>=2"]\n\n[tool.ruff]\nline-length = 100\n`;

/** A pyproject.toml with no ruff settings at all, for a change that adds them. */
const PYPROJECT_NO_RUFF = `[project]\nname = "fixture"\ndependencies = ["requests>=2"]\n`;

/** Write the stub Adapter's Attempt 1 change for H-02: the files the Worker leaves, as a diff. */
function attempt1(t: Run, files: Record<string, string>): void {
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, files));
}

/** Commit files on the fixture's main before the Runner starts, so the Ticket's worktree begins with them. */
function commitBase(t: Run, files: Record<string, string>): void {
  for (const [path, content] of Object.entries(files)) t.fixture.write(path, content);
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "base for this test");
}

/** Queue H-02 in `role` and run it; returns the stdout and H-02's outcome line. */
async function runCase(t: Run, role = "builder"): Promise<{ stdout: string; outcome: Record<string, unknown> }> {
  await queue(t, "H-02", role);
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const outcome = outcomes(t)[0];
  assert.ok(outcome, r.stdout + r.stderr);
  return { stdout: r.stdout, outcome };
}

/**
 * The Gate refused at `step` on Attempt 1 with `reason` in it, the Ticket is Blocked after three
 * Attempts, and the Verifier never ran: no exit code, and no Evidence folder for Attempt 1.
 */
function assertRefused(t: Run, run: { stdout: string; outcome: Record<string, unknown> }, step: string, reason: string): void {
  assert.equal(run.outcome.state, "blocked");
  assert.ok(run.stdout.includes(`attempt 1 failed at ${step}: the Gate refused`), run.stdout);
  assert.ok(String(run.outcome.reason).includes(reason), String(run.outcome.reason));
  assert.deepEqual(run.outcome.verifierExits, []);
  assert.equal(existsSync(join(t.evidence, "H-02", "attempt-1")), false);
}

/** The Gate's "held" for a Ticket whose Verifier ran once and passed. */
function assertHeld(run: { outcome: Record<string, unknown> }): void {
  assert.equal(run.outcome.state, "held");
  assert.deepEqual(run.outcome.verifierExits, [0]);
}

for (const [text, label] of PATTERNS) {
  test(`a builder adding \`${text}\` on a line is refused, naming file and line as \`${label}\`; the Verifier never runs`, async () => {
    const t = setup();
    attempt1(t, { "src/feature.ts": `export const f = 1;\nconst x = 1; // ${text}\n` });
    const run = await runCase(t);
    assertRefused(t, run, "no switching checks off", `src/feature.ts:2 adds \`${label}\``);
  });
}

test("only code files are judged: a markdown file that mentions noqa, and a test named unit.skip, both pass", async () => {
  const t = setup();
  attempt1(t, { "docs/notes.md": "We never add noqa here.\n", "src/unit.ts": `export const u = 1;\nunit.skip("x", () => {});\n` });
  assertHeld(await runCase(t));
});

test("the word-bounded patterns match real uses: it.only.each( is refused as it.only", async () => {
  const t = setup();
  attempt1(t, { "src/feature.test.ts": `export const f = 1;\nit.only.each([1])("n", () => {});\n` });
  const run = await runCase(t);
  assertRefused(t, run, "no switching checks off", "src/feature.test.ts:2 adds `it.only`");
});

test("a ruff setting as a root dotted key in pyproject.toml is refused, naming the file", async () => {
  const t = setup();
  commitBase(t, { "pyproject.toml": PYPROJECT_NO_RUFF });
  attempt1(t, { "pyproject.toml": `tool.ruff.line-length = 100\n${PYPROJECT_NO_RUFF}` });
  const run = await runCase(t);
  assertRefused(t, run, "no switching checks off", "pyproject.toml changes ruff settings");
});

test("a ruff setting as ruff.line-length under [tool] in pyproject.toml is refused, naming the file", async () => {
  const t = setup();
  commitBase(t, { "pyproject.toml": PYPROJECT_NO_RUFF });
  attempt1(t, { "pyproject.toml": `${PYPROJECT_NO_RUFF}\n[tool]\nruff.line-length = 100\n` });
  const run = await runCase(t);
  assertRefused(t, run, "no switching checks off", "pyproject.toml changes ruff settings");
});

test("the same suppressions on unchanged or removed lines pass: the Verifier runs and the Ticket is held", async () => {
  const t = setup();
  commitBase(t, { "src/legacy.ts": `export const a = 1;\n// @ts-ignore\nexport const b = 2; // noqa\nit.skip("old", () => {});\n` });
  attempt1(t, { "src/legacy.ts": `export const a = 3;\n// @ts-ignore\nexport const b = 2; // noqa\n` });
  assertHeld(await runCase(t));
});

test("a [tool.ruff] change in pyproject.toml is refused, naming the file; the Verifier never runs", async () => {
  const t = setup();
  commitBase(t, { "pyproject.toml": PYPROJECT });
  attempt1(t, { "pyproject.toml": PYPROJECT.replace("line-length = 100", "line-length = 120") });
  const run = await runCase(t);
  assertRefused(t, run, "no switching checks off", "pyproject.toml changes ruff settings");
});

test("a dependency change in pyproject.toml passes: the Verifier runs and the Ticket is held", async () => {
  const t = setup();
  commitBase(t, { "pyproject.toml": PYPROJECT });
  attempt1(t, { "pyproject.toml": PYPROJECT.replace(`"requests>=2"]`, `"requests>=2", "httpx>=0.27"]`) });
  assertHeld(await runCase(t));
});

/**
 * The builder Role denies these lint config names, so the scope check refuses them before this
 * step; check-maker, the only Role that may edit them, is exempt. So this step never sees a
 * config file edited by a Role that may edit it: this test pins the refusal the Worker gets.
 */
test("a builder's edit to ruff.toml or eslint.config.js is refused by the scope step first, and the Verifier never runs", async () => {
  const t = setup();
  attempt1(t, { "ruff.toml": "line-length = 120\n", "eslint.config.js": "export default [];\n" });
  const run = await runCase(t);
  assert.equal(run.outcome.state, "blocked");
  assert.ok(run.stdout.includes("attempt 1 failed at allowed files and lint"), run.stdout);
  assert.ok(String(run.outcome.reason).includes("ruff.toml"), String(run.outcome.reason));
  assert.deepEqual(run.outcome.verifierExits, []);
});

test("a check-maker Ticket with the same switch-offs passes this step: the test file's skip and noqa, ruff.toml and the [tool.ruff] change", async () => {
  const t = setup();
  commitBase(t, { "pyproject.toml": PYPROJECT, "src/feature.test.ts": `export const ok = true;\n` });
  attempt1(t, {
    "src/feature.test.ts": `export const ok = true;\nit.skip("later", () => {});\nconst x = 1; // noqa\n`,
    "ruff.toml": "line-length = 120\n",
    "pyproject.toml": PYPROJECT.replace("line-length = 100", "line-length = 120"),
  });
  assertHeld(await runCase(t, "check-maker"));
});

test("a suppression in an untracked file is refused too: the Gate reads what the Worker left uncommitted", async () => {
  const t = setup();
  t.env.STUB_QUEUE_CMD = "printf 'export const n = 1;\\n// noqa\\n' > src/untracked.ts";
  t.env.STUB_QUEUE_FOR = "H-02";
  const run = await runCase(t);
  assertRefused(t, run, "no switching checks off", "src/untracked.ts:2 adds `noqa`");
});
