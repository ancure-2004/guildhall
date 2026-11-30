/**
 * The Project's lint command (day-4 ticket 15): the Runner reads it at the Ticket's base commit and passes it to the Worker
 * as GUILD_LINT; the worktree's own config is never read; the Gate runs it inside the Box; a malformed config at base Blocks the
 * Ticket before the Worker starts. Real bwrap and the Runner, against a fixture Project; the stub Adapter is the Worker.
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { endedWithin, passingChange, queue, runner, setup, type Run } from "../runner-setup.ts";
import { makeDiff, startGuild, tempDir, test } from "../harness.ts";

/** A guild.config.json with the given number of Attempts (GUILD_CONFIG reaches the Runner). */
function attempts(t: Run, n: number): void {
  const file = join(tempDir("guild-lint-config-"), "guild.config.json");
  writeFileSync(file, JSON.stringify({ workers: 1, attempts: n }));
  t.env.GUILD_CONFIG = file;
}

/** Commit files to the fixture's main, so new worktrees have them at their base commit. */
function commitFiles(t: Run, files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) t.fixture.write(file, text);
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "lint config");
}

/** A lint command that loads a helper from `.lintrc.local`, an ignored file a Worker can write from the shell without the Gate's scope check seeing it. */
const LOADING_LINT = { command: ["sh", "-c", '. ./.lintrc.local 2>/dev/null; echo "$0:1: flagged at base"; exit 1', "{file}"] };

test("a lint helper the Worker plants in an ignored file runs inside the Box: nothing is written outside, and the base finding fails the Gate and reaches the next Worker", async () => {
  const t = setup();
  attempts(t, 2);
  const outside = mkdtempSync("/var/tmp/guild-lint-outside-");
  try {
    commitFiles(t, { ".gitignore": ".lintrc.local\n", "checks/lint.json": JSON.stringify(LOADING_LINT) });
    const envDir = tempDir("guild-lint-envs-");
    t.env.STUB_ENV_DIR = envDir;
    t.env.STUB_QUEUE_FOR = "H-02";
    t.env.STUB_QUEUE_CMD = `echo "touch '${outside}/marker'" > .lintrc.local`;
    await queue(t);
    writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, passingChange));
    const r = await runner(t);
    assert.equal(r.code, 0, r.stderr);
    assert.equal(existsSync(join(outside, "marker")), false, "the planted helper wrote nothing outside the Box");
    assert.match(r.stdout, /H-02: attempt 1 failed at allowed files and lint/);
    assert.match(readFileSync(join(envDir, "H-02.attempt-2.report.md"), "utf8"), /flagged at base/);
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});

test("with GUILD_IN_BOX set in the Runner's own environment, the Gate's lint still runs boxed", async () => {
  const t = setup();
  attempts(t, 1);
  t.env.GUILD_IN_BOX = "1";
  const outside = mkdtempSync("/var/tmp/guild-lint-outside-");
  try {
    commitFiles(t, { ".gitignore": ".lintrc.local\n", "checks/lint.json": JSON.stringify(LOADING_LINT) });
    t.env.STUB_QUEUE_FOR = "H-02";
    t.env.STUB_QUEUE_CMD = `echo "touch '${outside}/marker'" > .lintrc.local`;
    await queue(t);
    writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, passingChange));
    const r = await runner(t);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /H-02: attempt 1 failed at allowed files and lint/);
    assert.equal(existsSync(join(outside, "marker")), false, "the planted helper wrote nothing outside the Box");
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});

test("without bwrap the Gate's lint step Blocks the Ticket as an environment problem, and costs no second Attempt", async () => {
  const t = setup();
  attempts(t, 3);
  t.env.GUILD_BWRAP = "/nonexistent/bwrap";
  commitFiles(t, { "checks/lint.json": JSON.stringify({ command: ["sh", "-c", "exit 0", "{file}"] }) });
  await queue(t);
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, passingChange));
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - bwrap is not installed/);
  assert.doesNotMatch(r.stdout, /attempt 2 of/);
});

test("a Worker's change to the worktree's checks/lint.json does not change the command the Gate runs: the base command still flags the file", async () => {
  const t = setup();
  attempts(t, 1);
  commitFiles(t, { "checks/lint.json": JSON.stringify({ command: ["sh", "-c", 'echo "$0:1: flagged at base"; exit 1', "{file}"] }) });
  await queue(t, "H-02", "check-maker");
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, { "checks/lint.json": JSON.stringify({ command: ["sh", "-c", "exit 0", "{file}"] }) }));
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: attempt 1 failed at allowed files and lint: the Gate refused: lint findings in files you changed; fix them and stop again: checks\/lint\.json:1: flagged at base/);
});

test("the Worker gets the lint command of the base commit as GUILD_LINT, one line of JSON", async () => {
  const t = setup();
  attempts(t, 1);
  commitFiles(t, { "checks/lint.json": JSON.stringify({ command: ["sh", "-c", "exit 0", "{file}"] }) });
  const envDir = tempDir("guild-lint-envs-");
  t.env.STUB_ENV_DIR = envDir;
  await queue(t);
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, passingChange));
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
  const env = JSON.parse(readFileSync(join(envDir, "H-02.json"), "utf8")) as Record<string, string>;
  assert.deepEqual(JSON.parse(env.GUILD_LINT ?? "null"), { command: ["sh", "-c", "exit 0", "{file}"] });
});

test("a Project with no lint config at base gets no lint and no GUILD_LINT", async () => {
  const t = setup();
  attempts(t, 1);
  const envDir = tempDir("guild-lint-envs-");
  t.env.STUB_ENV_DIR = envDir;
  await queue(t);
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, passingChange));
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
  const env = JSON.parse(readFileSync(join(envDir, "H-02.json"), "utf8")) as Record<string, string>;
  assert.equal(env.GUILD_LINT, undefined);
});

test("a malformed lint config at base Blocks the Ticket before the Worker starts, naming the file", async () => {
  const t = setup();
  attempts(t, 1);
  commitFiles(t, { "checks/lint.json": JSON.stringify({ command: "eslint" }) });
  const envDir = tempDir("guild-lint-envs-");
  t.env.STUB_ENV_DIR = envDir;
  await queue(t);
  const run = startGuild(["run"], { env: t.env });
  const r = await endedWithin(run.result, 60_000);
  if (r === undefined) run.child.kill("SIGKILL");
  assert.ok(r !== undefined, "guild run ended");
  assert.match(r.stdout, /H-02: blocked - checks\/lint\.json: "command" must be a non-empty array of strings/);
  assert.equal(existsSync(join(envDir, "H-02.json")), false, "no Worker started");
});
