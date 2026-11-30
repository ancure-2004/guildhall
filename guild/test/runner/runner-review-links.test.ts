/**
 * The Runner's own run files never follow a link (day-4 ticket 09 review): a symlink planted where the Runner writes a must-fix list,
 * a Gate report or a Reviewer folder is refused, and what it points at is left alone.
 */
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, makeDiff, tempDir } from "../harness.ts";
import { outcomes, queue, runner, setup, type Run } from "../runner-setup.ts";

/** Attempt n's canned change: a file of its own. */
function attemptChanges(t: Run, n: number): void {
  writeFileSync(join(t.diffs, `H-02.attempt-${n}.diff`), makeDiff(t.fixture, { [`src/attempt-${n}.ts`]: `export const a${n} = ${n};\n` }));
}

/** A victim file the Runner must never write, and a symlink to it planted at `rel` under the Ticket's runs folder. */
function plant(t: Run, rel: string): string {
  const victim = join(tempDir("guild-victim-"), "victim.txt");
  writeFileSync(victim, "untouched\n");
  const link = join(t.state, "runs", "H-02", rel);
  mkdirSync(join(link, ".."), { recursive: true });
  symlinkSync(victim, link);
  return victim;
}

test("a symlink planted at the must-fix file is refused, and its target is left untouched", async () => {
  const t = setup();
  await queue(t);
  attemptChanges(t, 1);
  t.env.STUB_REVIEW = "fix-then-pass";
  const victim = plant(t, "attempt-2/must-fix.md");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const line = outcomes(t)[0];
  assert.equal(line.state, "blocked");
  assert.match(String(line.reason), /a link or non-regular file is in the way/);
  assert.equal(readFileSync(victim, "utf8"), "untouched\n");
});

test("a symlink planted at the Gate report file is refused, and its target is left untouched", async () => {
  const t = setup();
  await queue(t);
  attemptChanges(t, 1);
  t.fixture.setVerifierExits(1, 0);
  const victim = plant(t, "attempt-2/gate-report.md");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const line = outcomes(t)[0];
  assert.equal(line.state, "blocked");
  assert.match(String(line.reason), /a link or non-regular file is in the way/);
  assert.equal(readFileSync(victim, "utf8"), "untouched\n");
});

test("a symlink planted at the Reviewer's worker.log is refused, and its target is left untouched", async () => {
  const t = setup();
  await queue(t);
  attemptChanges(t, 1);
  const victim = plant(t, "review-1/worker.log");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const line = outcomes(t)[0];
  assert.equal(line.state, "blocked");
  assert.match(String(line.reason), /a link or non-regular file is in the way|ELOOP/);
  assert.equal(readFileSync(victim, "utf8"), "untouched\n");
});

test("a symlink planted as the Reviewer's whole folder is refused, and the folder behind it gets nothing", async () => {
  const t = setup();
  await queue(t);
  attemptChanges(t, 1);
  const behind = tempDir("guild-behind-");
  mkdirSync(join(t.state, "runs", "H-02"), { recursive: true });
  symlinkSync(behind, join(t.state, "runs", "H-02", "review-1"));

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const line = outcomes(t)[0];
  assert.equal(line.state, "blocked");
  assert.match(String(line.reason), /a link or non-regular file is in the way/);
  assert.deepEqual(readdirSync(behind), []);
});
