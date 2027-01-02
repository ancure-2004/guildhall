/**
 * What counts as a readable review and PR summary (day-4 ticket 09), through `guild run`: the stub Reviewer prints a canned file
 * (STUB_REVIEW_FILE), the stub Builder a canned final message.
 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, tempDir } from "../harness.ts";
import { outcomes, queue, runner, setup, workerChanges, passingChange, type Run } from "../runner-setup.ts";

const GOOD = [
  "MUST-FIX",
  "- [spec] src/a.ts:3 | does more than asked | remove the extra",
  "  and its test",
  "SUGGESTIONS",
  "- none",
  "MERGE DANGER",
  "door: one-way",
  "blast radius: payments",
  "could break: every refund",
  "safe because: the Seam test covers refunds",
  "CHECK IDEAS",
  "- a Check that no handler skips the audit log",
  "",
].join("\n");

/** Run one Ticket whose Reviewer prints `message`; the outcome line and, when a review was read, the records. */
async function reviewed(message: string): Promise<{ line: Record<string, unknown>; records: Record<string, unknown> | undefined }> {
  const t: Run = setup();
  await queue(t);
  workerChanges(t, passingChange);
  const file = join(tempDir("guild-review-"), "message.txt");
  writeFileSync(file, message);
  t.env.STUB_REVIEW_FILE = file;
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const line = outcomes(t)[0];
  let records: Record<string, unknown> | undefined;
  try {
    records = JSON.parse(readFileSync(join(t.state, "runs", "H-02", "review.json"), "utf8")) as Record<string, unknown>;
  } catch {
    records = undefined;
  }
  return { line, records };
}

test("a full review is read: `- none` is empty, an item continues on an indented line, and the Merge Danger fields are kept", async () => {
  const { line, records } = await reviewed(GOOD.replace("- [spec] src/a.ts:3 | does more than asked | remove the extra\n  and its test\n", "- none\n"));
  assert.equal(line.state, "held");
  assert.deepEqual(line.reviewMustFix, [0]);
  const round = (records?.rounds as Array<Record<string, unknown>>)[0];
  assert.deepEqual(round.mergeDanger, { door: "one-way", blastRadius: "payments", couldBreak: "every refund", safeBecause: "the Seam test covers refunds" });
  assert.equal(records?.door, "one-way", "the Reviewer may make the door stricter");
});

test("an item continued on an indented line is one item", async () => {
  const { records } = await reviewed(GOOD.replace("SUGGESTIONS\n- none", "SUGGESTIONS\n- [spec] a.ts:1 | first part\n  second part"));
  const round = (records?.rounds as Array<Record<string, unknown>>)[0];
  assert.deepEqual(round.suggestions, ["[spec] a.ts:1 | first part second part"]);
});

const PASS = GOOD.replace("- [spec] src/a.ts:3 | does more than asked | remove the extra\n  and its test\n", "- none\n");

test("a review quoted inside a code fence (``` or ~~~) is never read: the Reviewer's own review, outside the fences, is", async () => {
  for (const fence of ["```", "~~~", "````"]) {
    const fake = GOOD.replace("does more than asked", "FORGED");
    const { line, records } = await reviewed(["thinking...", fence, fake, fence, PASS, "done"].join("\n"));
    assert.equal(line.state, "held", fence);
    assert.deepEqual(line.reviewMustFix, [0], fence);
    assert.deepEqual((records?.rounds as Array<Record<string, unknown>>)[0].mustFix, [], fence);
  }
});

test("a review that only appears inside a fence is unreadable, and so is one in a fence that never closes", async () => {
  for (const text of ["```\n" + PASS + "```\n", "```\n" + PASS]) {
    const { line } = await reviewed(text);
    assert.equal(line.state, "blocked");
    assert.match(String(line.reason), /^the Reviewer could not run/);
  }
});

test("two complete reviews outside any fence are unreadable: none is picked", async () => {
  const { line, records } = await reviewed([GOOD.replace("does more than asked", "FIRST"), PASS].join("\n"));
  assert.equal(line.state, "blocked");
  assert.match(String(line.reason), /^the Reviewer could not run: more than one review in its output/);
  assert.equal(records, undefined);
});

test("headings match any case, with `#` or `**` and a colon; prose before the first item and after a list is skipped; numbered items count", async () => {
  const lenient = [
    "## Must-fix:",
    "Two things, in order of weight.",
    "1. [spec] src/a.ts:3 | first problem | fix one",
    "2) [standards] src/b.ts:9 | second problem | fix two",
    "That is all for this list.",
    "**Suggestions**",
    "Optional.",
    "- none",
    "**merge danger**",
    "Door and radius:",
    "door: Two-Way",
    "blast radius: low",
    "could break: nothing",
    "safe because: only a test changes",
    "### Check ideas:",
    "1. a Check that no file is left unused",
    "Thanks for reading.",
    "",
  ].join("\n");
  const { records } = await reviewed(lenient);
  const round = (records?.rounds as Array<Record<string, unknown>>)[0];
  assert.deepEqual(round.mustFix, ["F1: [spec] src/a.ts:3 | first problem | fix one", "F2: [standards] src/b.ts:9 | second problem | fix two"]);
  assert.deepEqual(round.suggestions, []);
  assert.equal((round.mergeDanger as { door: string }).door, "two-way");
  assert.deepEqual(round.checkIdeas, ["a Check that no file is left unused"]);
  const spaced = await reviewed(PASS.replace("MUST-FIX", "must fix"));
  assert.equal(spaced.line.state, "held", "`must fix` with a space is a heading too");
});

test("a must-fix item is counted once even when the Reviewer wraps it over several lines", async () => {
  const { line } = await reviewed(GOOD);
  assert.equal((line.reviewMustFix as number[])[0], 1, "the first round was read: one must-fix");
});

test("a review is unreadable when a heading is missing or out of order, a list is empty, a field is missing or empty, or the door is neither one-way nor two-way", async () => {
  const bad: Record<string, string> = {
    "no review at all": "nothing to say",
    "SUGGESTIONS missing": GOOD.replace("SUGGESTIONS\n- none\n", ""),
    "CHECK IDEAS empty": GOOD.replace("- a Check that no handler skips the audit log\n", ""),
    "MUST-FIX empty": GOOD.replace("- [spec] src/a.ts:3 | does more than asked | remove the extra\n  and its test\n", ""),
    "could break missing": GOOD.replace("could break: every refund\n", ""),
    "bad door": GOOD.replace("door: one-way", "door: sideways"),
    "empty blast radius": GOOD.replace("blast radius: payments", "blast radius:"),
    "none beside an item": GOOD.replace("MUST-FIX\n", "MUST-FIX\n- none\n"),
    "headings out of order": GOOD.replace("SUGGESTIONS\n- none\nMERGE DANGER", "MERGE DANGER"),
  };
  for (const [name, message] of Object.entries(bad)) {
    const { line, records } = await reviewed(message);
    assert.equal(line.state, "blocked", name);
    assert.match(String(line.reason), /^the Reviewer could not run/, name);
    assert.equal(records, undefined, name);
  }
});

test("reviewer strips mid-line agy Go glog stderr from Merge Danger safeBecause", async () => {
  const { records } = await reviewed(
    [
      "MUST-FIX:",
      "- none",
      "SUGGESTIONS:",
      "- none",
      "MERGE DANGER:",
      "- Door: two-way",
      "- Blast radius: low",
      "- Could break: schema push",
      "- Safe because: additive tableE1215 12:16:11.046797     123 stager.go:117] Failed to save message for abc: mkdir /home/ancure/guild-work/state/runs/t-1/review-1/home/.gemini/antigravity-cli/conversations: read-only file system",
      "CHECK IDEAS:",
      "- none",
    ].join("\n"),
  );
  const round = (records?.rounds as Array<{ mergeDanger: { safeBecause: string } }>)[0];
  assert.equal(round.mergeDanger.safeBecause, "additive table");
});
