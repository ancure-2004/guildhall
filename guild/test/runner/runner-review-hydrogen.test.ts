/**
 * The bullet-heading review Hydrogen wrote in the real agy check PROOF-03 (day-4 ticket 18), replayed through the stub Reviewer. The real
 * output had no MERGE DANGER or CHECK IDEAS, so it stays unreadable; with them added in the same style it is read, and ticket 09's
 * one-review-only and fence-proof rules still hold.
 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, tempDir } from "../harness.ts";
import { outcomes, queue, runner, setup, workerChanges, passingChange } from "../runner-setup.ts";

/** The real PROOF-03 output, first block, with paths replaced. */
const REAL = [
  "- **Must-fix**: none (pass).",
  "- **Suggestions**:",
  "  - `src/greet.sh`, line 3: extra trailing blank line added at the end of the file; remove it to keep the file tidy.",
  "  - `tests/test_greet.sh`, line 2: `out=\"$(./src/greet.sh)\"` ignores the exit status of `./src/greet.sh` and strips trailing newlines; consider checking the exit code as well (e.g. `out=\"$(./src/greet.sh)\" || exit 1`).",
  "I am blocked by the Stop hook: I did not modify src/greet.sh or tests/test_greet.sh (those are the Builder's changes from diff.patch), and as a read-only Reviewer I am not permitted to run commands or modify/checkout files in the worktree.",
  "",
].join("\n");
const MERGE_DANGER = ["- **Merge Danger**:", "  - door: two-way", "  - blast radius: greeting", "  - could break: the greeting script's callers", "  - safe because: the Seam test runs it", ""].join("\n");
const CHECK_IDEAS = ["- **Check ideas**:", "  - a Check that no script ends in a blank line", ""].join("\n");
/** The real review with its prose line cut off, so a section follows it directly. */
const SECTIONS_BEFORE_PROSE = REAL.split("\n").slice(0, 5).join("\n") + "\n";
const COMPLETE = SECTIONS_BEFORE_PROSE + MERGE_DANGER + CHECK_IDEAS;

async function reviewed(message: string): Promise<{ line: Record<string, unknown>; round: Record<string, unknown> | undefined }> {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  const file = join(tempDir("guild-review-"), "message.txt");
  writeFileSync(file, message);
  t.env.STUB_REVIEW_FILE = file;
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const line = outcomes(t)[0];
  try {
    const records = JSON.parse(readFileSync(join(t.state, "runs", "H-02", "review.json"), "utf8")) as { rounds: Array<Record<string, unknown>> };
    return { line, round: records.rounds[0] };
  } catch {
    return { line, round: undefined };
  }
}

test("Hydrogen's real bullet-heading review is read once it has a MERGE DANGER and CHECK IDEAS section", async () => {
  const { line, round } = await reviewed(COMPLETE);
  assert.equal(line.state, "held");
  assert.deepEqual(round?.mustFix, []);
  assert.equal((round?.suggestions as string[]).length, 2);
  assert.match((round?.suggestions as string[])[1], /ignores the exit status of/);
  assert.deepEqual(round?.mergeDanger, { door: "two-way", blastRadius: "greeting", couldBreak: "the greeting script's callers", safeBecause: "the Seam test runs it" });
  assert.deepEqual(round?.checkIdeas, ["a Check that no script ends in a blank line"]);
});

test("the real output as it was (no MERGE DANGER, no CHECK IDEAS), or missing either one, is unreadable", async () => {
  for (const text of [REAL, SECTIONS_BEFORE_PROSE + CHECK_IDEAS, SECTIONS_BEFORE_PROSE + MERGE_DANGER]) {
    const { line } = await reviewed(text);
    assert.equal(line.state, "blocked");
    assert.match(String(line.reason), /^the Reviewer could not run/);
  }
});

test("a bullet-heading review repeated (as the looping Reviewer did) is more than one review, never picked", async () => {
  const { line } = await reviewed(COMPLETE + COMPLETE);
  assert.equal(line.state, "blocked");
  assert.match(String(line.reason), /more than one review/);
});

test("a bullet-heading review inside a code fence is never read", async () => {
  const { line } = await reviewed("```\n" + COMPLETE + "```\n");
  assert.equal(line.state, "blocked");
});

test("a bullet-heading must-fix with its text after the colon, and nested items, are read as the must-fix list", async () => {
  const text = COMPLETE.replace("- **Must-fix**: none (pass).", "- **Must-fix**:\n  - [spec] src/a.ts:3 | does more than asked | remove it");
  const { line, round } = await reviewed(text);
  assert.equal(line.state, "blocked", "the stub prints the same must-fix again in round two, which Blocks");
  assert.match(String(line.reason), /still asks for changes/);
  assert.deepEqual(round?.mustFix, ["F1: [spec] src/a.ts:3 | does more than asked | remove it"]);
});

test("the output template copied back unfilled is unreadable, even with a valid door, so its placeholders are never read as must-fix items", async () => {
  const unfilled = [
    "MUST-FIX",
    "- [spec|standards] <file>:<line> | <problem> | <fix>   (or: - none)",
    "SUGGESTIONS",
    "- [spec|standards] <file>:<line> | <suggestion>   (or: - none)",
    "MERGE DANGER",
    "door: two-way",
    "blast radius: <one word>",
    "could break: <one line>",
    "safe because: <the one fact the change is safe because of>",
    "CHECK IDEAS",
    "- <a mistake here that a Check could catch>   (or: - none)",
    "",
  ].join("\n");
  const { line } = await reviewed(unfilled);
  assert.equal(line.state, "blocked");
  assert.match(String(line.reason), /^the Reviewer could not run/);
});
