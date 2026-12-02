/**
 * Posting the Reviewer's must-fix list on the Ticket's GitHub Issue (`commentIssueMustFix`), at the `guild run` Seam with stub `gh`:
 * - Round 1 must-fix posts a `gh issue comment` with the findings before Attempt 2 runs and opens a PR.
 * - Round 2 must-fix posts a second `gh issue comment` before blocking.
 * - A Ticket without an Issue (no origin) skips commenting and still retries cleanly.
 * - A private word in a must-fix finding is refused without calling `gh` and without echoing the word.
 * - A failing `gh issue comment` logs a warning and still allows Attempt 2 to run and pass.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeDiff, tempDir, test } from "../harness.ts";
import { privateWords, type GhCall } from "../delivery-setup.ts";
import { passingChange, queue, runner, setup, withOrigin, workerChanges, type Run } from "../runner-setup.ts";

/** Attempt n's canned change: a file of its own so each Attempt adds to the branch. */
function attemptChanges(t: Run, n: number): void {
  writeFileSync(join(t.diffs, `H-02.attempt-${n}.diff`), makeDiff(t.fixture, { [`src/attempt-${n}.ts`]: `export const a${n} = ${n};\n` }));
}

/** A Project with an origin, stub `gh` logging, private words, and Ticket H-02 queued with its Issue. */
async function queued(...words: string[]): Promise<{ t: Run; log: string }> {
  const t = setup();
  withOrigin(t);
  const log = join(tempDir("guild-gh-comment-"), "gh.jsonl");
  delete t.env.STUB_GH_FAIL;
  t.env.STUB_GH_LOG = log;
  privateWords(t, "zzz-no-such-word", ...words);
  await queue(t);
  return { t, log };
}

/** Every `issue comment` call the stub recorded. */
function issueComments(log: string): GhCall[] {
  if (!existsSync(log)) return [];
  return readFileSync(log, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as GhCall)
    .filter((c) => c.argv[0] === "issue" && c.argv[1] === "comment");
}

test("Reviewer must-fix on round 1 posts the findings on the Ticket's GitHub Issue", async () => {
  const { t, log } = await queued();
  attemptChanges(t, 1);
  attemptChanges(t, 2);
  t.env.STUB_REVIEW = "fix-then-pass";

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: posted must-fix list on Issue #7/);
  assert.match(r.stdout, /H-02: ready -/);

  const comments = issueComments(log);
  assert.equal(comments.length, 1);
  assert.equal(comments[0].argv[2], "7");
  assert.match(comments[0].stdin, /## Reviewer must-fix \(round 1, attempt 1\)/);
  assert.match(comments[0].stdin, /^- /m);
});

test("Reviewer must-fix on round 2 posts both rounds' findings on the Ticket's GitHub Issue before blocking", async () => {
  const { t, log } = await queued();
  attemptChanges(t, 1);
  attemptChanges(t, 2);
  t.env.STUB_REVIEW = "fix-twice";

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - the Reviewer still asks for changes/);

  const comments = issueComments(log);
  assert.equal(comments.length, 2);
  assert.match(comments[0].stdin, /round 1, attempt 1/);
  assert.match(comments[1].stdin, /round 2, attempt 2/);
});

test("a Ticket without a GitHub Issue skips commenting and still completes its retry", async () => {
  const t = setup();
  const log = join(tempDir("guild-gh-no-issue-"), "gh.jsonl");
  t.env.STUB_GH_LOG = log;
  await queue(t);
  attemptChanges(t, 1);
  attemptChanges(t, 2);
  t.env.STUB_REVIEW = "fix-then-pass";

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held - Reviewed/);
  assert.equal(issueComments(log).length, 0);
});

test("a private word in a Reviewer must-fix finding is refused without calling gh or echoing the word", async () => {
  const secret = "secretclientword";
  const { t, log } = await queued(secret);
  workerChanges(t, passingChange);
  const reviewFile = join(tempDir("guild-review-secret-"), "review.txt");
  writeFileSync(
    reviewFile,
    [
      "MUST-FIX",
      `- [standards] src/new.ts:1 | fix leak for ${secret} | remove it`,
      "SUGGESTIONS",
      "- none",
      "MERGE DANGER",
      "door: two-way",
      "blast radius: low",
      "could break: nothing",
      "safe because: small change",
      "CHECK IDEAS",
      "- none",
      "",
    ].join("\n"),
  );
  t.env.STUB_REVIEW = "file";
  t.env.STUB_REVIEW_FILE = reviewFile;
  t.env.GUILD_ATTEMPTS = "1";

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(issueComments(log).length, 0);
  assert.match(r.stdout, /warning: could not post must-fix list on Issue: a private word is in the Issue/);
});

test("a failing gh issue comment logs a warning and still allows Attempt 2 to pass", async () => {
  const { t, log } = await queued();
  attemptChanges(t, 1);
  attemptChanges(t, 2);
  t.env.STUB_REVIEW = "fix-then-pass";
  t.env.STUB_GH_FAIL = "issue-comment";

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /warning: could not post must-fix list on Issue: gh issue comment #7 failed/);
  assert.match(r.stdout, /H-02: ready -/);
  assert.equal(issueComments(log).length, 1);
});
