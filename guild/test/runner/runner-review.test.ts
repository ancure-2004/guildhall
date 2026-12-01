/**
 * The Reviewer step (day-4 ticket 09), at the `guild run` Seam with the stub Adapter's Reviewer mode (STUB_REVIEW): one review
 * after the Gate passes, a fresh Builder on must-fix, one last review, a Block on a second must-fix or an unreadable review.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, makeDiff, tempDir } from "../harness.ts";
import { finalMessage, outcomes, queue, runner, setup, workerChanges, passingChange, type Run } from "../runner-setup.ts";

/** Attempt n's canned change: a file of its own, so each Attempt adds to the last one's branch. */
function attemptChanges(t: Run, n: number): void {
  writeFileSync(join(t.diffs, `H-02.attempt-${n}.diff`), makeDiff(t.fixture, { [`src/attempt-${n}.ts`]: `export const a${n} = ${n};\n` }));
}

/** A settings file with `json` as its content, reaching the Runner and the Worker's hooks. */
function config(t: Run, json: object): void {
  const file = join(tempDir("guild-config-"), "guild.config.json");
  writeFileSync(file, JSON.stringify(json));
  t.env.GUILD_CONFIG = file;
}

/** A started Reviewer's env file in the stub's record folder (round n), or undefined. */
function reviewEnv(envDir: string, round: number): Record<string, string> | undefined {
  const file = join(envDir, `H-02.review-${round}.json`);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, string>) : undefined;
}

/** The Ticket's records file for ticket 10. */
function records(t: Run): Record<string, unknown> {
  return JSON.parse(readFileSync(join(t.state, "runs", "H-02", "review.json"), "utf8")) as Record<string, unknown>;
}

test("a Gate-passed Ticket gets one Reviewer run, on the configured model, with the diff and the PR summary; a pass holds it", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  finalMessage(t, "Done.\n\n## PR summary\n\nsrc/new.ts (new): exports n = 2\n\nFOUND (not fixed)\n- none\n");
  const envDir = tempDir("guild-envs-");
  t.env.STUB_ENV_DIR = envDir;

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held - Reviewed; the Project has no origin remote, so no PR is opened/);
  const env = reviewEnv(envDir, 1);
  assert.ok(env, "the Reviewer started");
  assert.equal(env.GUILD_ROLE, "reviewer");
  assert.equal(env.GUILD_MODEL, "gemini-4-hydrogen-low");
  assert.equal(reviewEnv(envDir, 2), undefined, "exactly one review");
  assert.match(readFileSync(join(envDir, "H-02.review-1.diff"), "utf8"), /^\+export const n = 2;$/m);
  assert.match(readFileSync(join(envDir, "H-02.review-1.diff"), "utf8"), /src\/new\.ts/);
  assert.match(readFileSync(join(envDir, "H-02.review-1.pr.md"), "utf8"), /exports n = 2/);
  assert.equal(existsSync(join(envDir, "H-02.attempt-2.json")), false);
});

test("the Reviewer's model comes from guild.config.json's reviewer.model", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  config(t, { reviewer: { model: "gemini-9-test" } });
  const envDir = tempDir("guild-envs-");
  t.env.STUB_ENV_DIR = envDir;

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(reviewEnv(envDir, 1)?.GUILD_MODEL, "gemini-9-test");
  assert.equal(outcomes(t)[0].reviewer, "gemini-9-test");
});

test("the Reviewer's copy is read-only inside the Box: a write it tries is refused", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  t.env.STUB_REVIEW_BOXED_CMD = "touch reviewer-wrote 2>/dev/null && echo WROTE || echo WRITE-DENIED";

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const log = readFileSync(join(t.state, "runs", "H-02", "review-1", "worker.log"), "utf8");
  assert.match(log, /WRITE-DENIED/);
  assert.doesNotMatch(log, /WROTE/);
  assert.equal(existsSync(join(t.projects, "herald--H-02", "reviewer-wrote")), false);
  assert.match(r.stdout, /H-02: held/);
});

test("a Gate that fails every Attempt never starts a Reviewer", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  t.fixture.setVerifierExits(1);
  const envDir = tempDir("guild-envs-");
  t.env.STUB_ENV_DIR = envDir;

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(outcomes(t)[0].state, "blocked");
  assert.equal(reviewEnv(envDir, 1), undefined);
  assert.deepEqual(outcomes(t)[0].reviewMustFix, []);
});

test("must-fix: a fresh Builder gets the must-fix list, the whole Gate runs again, then one last review passes", async () => {
  const t = setup();
  await queue(t);
  attemptChanges(t, 1);
  attemptChanges(t, 2);
  t.env.STUB_REVIEW = "fix-then-pass";
  const envDir = tempDir("guild-envs-");
  t.env.STUB_ENV_DIR = envDir;

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held - Reviewed; the Project has no origin remote, so no PR is opened/);
  const first = JSON.parse(readFileSync(join(envDir, "H-02.attempt-1.json"), "utf8")) as Record<string, string>;
  assert.equal(first.GUILD_MUST_FIX, undefined);
  const second = JSON.parse(readFileSync(join(envDir, "H-02.attempt-2.json"), "utf8")) as Record<string, string>;
  assert.equal(second.GUILD_ATTEMPT, "2");
  assert.ok(second.GUILD_MUST_FIX?.endsWith("runs/H-02/attempt-2/must-fix.md"), second.GUILD_MUST_FIX);
  const list = readFileSync(join(envDir, "H-02.attempt-2.mustfix.md"), "utf8");
  assert.match(list, /\[standards\] src\/new\.ts:1 \| magic number \| fix it/);
  assert.ok(reviewEnv(envDir, 1) && reviewEnv(envDir, 2), "two reviews");
  assert.equal(reviewEnv(envDir, 3), undefined, "never a third");
  assert.equal(existsSync(join(t.state, "runs", "H-02", "review-1", "must-fix.md")), false, "Round 1 has no prior must-fix.md");
  const r2MustFix = readFileSync(join(t.state, "runs", "H-02", "review-2", "must-fix.md"), "utf8");
  assert.match(r2MustFix, /\[standards\] src\/new\.ts:1 \| magic number \| fix it/, "Round 2 gets Round 1's must-fix.md");
  const line = outcomes(t)[0];
  assert.equal(line.state, "held");
  assert.equal(line.attempts, 2);
  assert.deepEqual(line.verifierExits, [0, 0], "the Gate ran again before the second review");
  assert.deepEqual(line.reviewMustFix, [1, 0]);
  assert.equal(line.reviewer, "gemini-4-hydrogen-low");
  assert.equal((line.perAttempt as Array<{ end: string }>)[0].end, "must-fix");
});

test("must-fix twice: Blocked with the findings as the reason; two reviews, never a third", async () => {
  const t = setup();
  await queue(t);
  attemptChanges(t, 1);
  attemptChanges(t, 2);
  t.env.STUB_REVIEW = "fix-twice";
  const envDir = tempDir("guild-envs-");
  t.env.STUB_ENV_DIR = envDir;

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const line = outcomes(t)[0];
  assert.equal(line.state, "blocked");
  assert.match(String(line.reason), /Reviewer/);
  assert.match(String(line.reason), /second-round issue/);
  assert.equal(line.attempts, 2);
  assert.deepEqual(line.reviewMustFix, [1, 1]);
  assert.equal(reviewEnv(envDir, 3), undefined, "never a third review");
  assert.equal(existsSync(join(envDir, "H-02.attempt-3.json")), false, "no third Builder");
  assert.equal(records(t).passed, false);
});

test("must-fix with no Attempt left Blocks with the findings instead of starting another Builder", async () => {
  const t = setup();
  await queue(t);
  attemptChanges(t, 1);
  config(t, { attempts: 1 });
  t.env.STUB_REVIEW = "fix-then-pass";
  const envDir = tempDir("guild-envs-");
  t.env.STUB_ENV_DIR = envDir;

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const line = outcomes(t)[0];
  assert.equal(line.state, "blocked");
  assert.match(String(line.reason), /magic number/);
  assert.match(String(line.reason), /no Attempt left/);
  assert.equal(existsSync(join(envDir, "H-02.attempt-2.json")), false);
  assert.equal(reviewEnv(envDir, 2), undefined);
});

test("output the Runner cannot read, or a Reviewer that fails to run, Blocks with \"the Reviewer could not run\"", async () => {
  for (const mode of ["garbage", "fail"]) {
    const t = setup();
    await queue(t);
    workerChanges(t, passingChange);
    t.env.STUB_REVIEW = mode;

    const r = await runner(t);
    assert.equal(r.code, 0, r.stderr);
    const line = outcomes(t)[0];
    assert.equal(line.state, "blocked", mode);
    assert.match(String(line.reason), /^the Reviewer could not run/, mode);
    assert.deepEqual(line.reviewMustFix, [], mode);
    assert.equal(line.reviewer, "gemini-4-hydrogen-low", mode);
  }
});

test("the Ticket's records hold the suggestions, Merge Danger, check ideas and the PR summary for ticket 10", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  finalMessage(t, "Done.\n\n## PR summary\n\n```\nsrc/new.ts\n  + n\n```\n\nFOUND (not fixed)\n- none\n");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const saved = records(t);
  assert.equal(saved.ticket, "H-02");
  assert.equal(saved.model, "gemini-4-hydrogen-low");
  assert.equal(saved.passed, true);
  assert.equal(saved.door, "two-way");
  assert.match(String(saved.prSummary), /src\/new\.ts/);
  assert.match(String(saved.prSummary), /\+ n/);
  assert.doesNotMatch(String(saved.prSummary), /FOUND/);
  const rounds = saved.rounds as Array<Record<string, unknown>>;
  assert.equal(rounds.length, 1);
  assert.equal(rounds[0].round, 1);
  assert.equal(rounds[0].attempt, 1);
  assert.deepEqual(rounds[0].mustFix, []);
  assert.deepEqual(rounds[0].suggestions, ["[standards] src/new.ts:1 | name the constant clearly"]);
  assert.deepEqual(rounds[0].mergeDanger, { door: "two-way", blastRadius: "low", couldBreak: "nothing outside src/new.ts", safeBecause: "the change adds one file" });
  assert.deepEqual(rounds[0].checkIdeas, ["a Check that no file exports an unused constant"]);
});

test("the Builder Role and both Playbooks ask for the PR summary, within their line caps", () => {
  const home = join(import.meta.dirname, "../../..");
  const role = readFileSync(join(home, "roles/builder/builder.md"), "utf8");
  assert.match(role, /PR summary/);
  assert.ok(role.trimEnd().split("\n").length <= 30, "Role cap");
  for (const playbook of ["feature", "bug-fix"]) {
    const text = readFileSync(join(home, "playbooks", `${playbook}.md`), "utf8");
    assert.match(text.split("**Final message:**")[1] ?? "", /PR summary/, playbook);
    assert.ok(text.trimEnd().split("\n").length <= 22, `${playbook} cap`);
  }
});

test("when the Attempt after a must-fix fails the Gate, the next Builder gets the Gate report and the still-open must-fix list", async () => {
  const t = setup();
  await queue(t);
  attemptChanges(t, 1);
  attemptChanges(t, 2);
  attemptChanges(t, 3);
  t.fixture.setVerifierExits(0, 1, 0);
  t.env.STUB_REVIEW = "fix-then-pass";
  const envDir = tempDir("guild-envs-");
  t.env.STUB_ENV_DIR = envDir;

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const line = outcomes(t)[0];
  assert.equal(line.state, "held");
  assert.equal(line.attempts, 3);
  assert.deepEqual(line.reviewMustFix, [1, 0]);
  const second = JSON.parse(readFileSync(join(envDir, "H-02.attempt-2.json"), "utf8")) as Record<string, string>;
  assert.ok(second.GUILD_MUST_FIX && !second.GUILD_GATE_REPORT, "Attempt 2: the must-fix list only");
  const third = JSON.parse(readFileSync(join(envDir, "H-02.attempt-3.json"), "utf8")) as Record<string, string>;
  assert.ok(third.GUILD_MUST_FIX && third.GUILD_GATE_REPORT, "Attempt 3: both");
  assert.match(readFileSync(join(envDir, "H-02.attempt-3.report.md"), "utf8"), /Step: Verifier/);
  const list = readFileSync(join(envDir, "H-02.attempt-3.mustfix.md"), "utf8");
  assert.match(list, /magic number/);
  assert.doesNotMatch(list, /Gate passed the last Attempt/);
});

test("door routing: two-way Round 1 uses fastModel; one-way Round 1 uses model and Round 2 uses fastModel", async () => {
  const t = setup();
  await queue(t, "H-02", "builder", { door: "one-way" });
  attemptChanges(t, 1);
  attemptChanges(t, 2);
  t.env.STUB_REVIEW = "fix-then-pass";
  const envDir = tempDir("guild-envs-");
  t.env.STUB_ENV_DIR = envDir;

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(reviewEnv(envDir, 1)?.GUILD_MODEL, "gemini-4-hydrogen-medium");
  assert.equal(reviewEnv(envDir, 2)?.GUILD_MODEL, "gemini-4-hydrogen-low");
  const saved = records(t);
  assert.equal(saved.model, "gemini-4-hydrogen-low");
  const rounds = saved.rounds as Array<{ model: string }>;
  assert.deepEqual(rounds.map((rd) => rd.model), ["gemini-4-hydrogen-medium", "gemini-4-hydrogen-low"]);
  assert.equal(outcomes(t)[0].reviewer, "gemini-4-hydrogen-low");
});
