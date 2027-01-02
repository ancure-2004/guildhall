/**
 * PR delivery (day-4 ticket 10), at the `guild run` Seam: the fixture Project's `origin` is a local bare repo and `gh` is a stub
 * (fixtures/stub-gh.ts) that records what it was asked. A reviewed Ticket's branch is pushed, one PR opened, the Ticket is Ready.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, tempDir } from "../harness.ts";
import { flagValue, ghCalls, prCreates, remoteBranches, withDelivery } from "../delivery-setup.ts";
import { finalMessage, outcomes, passingChange, queue, runner, setup, today, workerChanges } from "../runner-setup.ts";

test("a reviewed Ticket's branch is pushed and one PR is opened with gh against main; the Ticket is Ready with its PR link and its copy is gone", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  await queue(t);
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: ready - https:\/\/github\.com\/stub-owner\/stub-repo\/pull\/7/);
  assert.deepEqual(remoteBranches(t, bare), ["feat/add-a-constant-h-02", "main"]);
  assert.equal(t.fixture.git("-C", bare, "show", "feat/add-a-constant-h-02:src/new.ts"), "export const n = 2;");
  const creates = prCreates(log);
  assert.equal(creates.length, 1);
  const call = creates[0];
  assert.equal(flagValue(call, "--base"), "main");
  assert.equal(flagValue(call, "--head"), "feat/add-a-constant-h-02");
  assert.match(flagValue(call, "--repo") ?? "", /^[\w.-]+\/guild-origin-[\w-]+$/);
  assert.equal(flagValue(call, "--title"), "Add a constant H-02 (#7)", "the PR title is the plain heading and the Issue number");
  assert.ok(flagValue(call, "--body-file"));
  const out = outcomes(t)[0];
  assert.equal(out.state, "ready");
  assert.equal(out.pr, "https://github.com/stub-owner/stub-repo/pull/7");
  assert.match((await today(t.env, "herald")).section, /ready +ticket +H-02 .*\n +Ready: https:\/\/github\.com\/stub-owner\/stub-repo\/pull\/7/);
  assert.equal(existsSync(join(t.projects, "herald--H-02")), false, "the copy is deleted after Ready");
  assert.equal(ghCalls(log).some((c) => c.argv.includes("merge")), false);
});

/** The first `pr create` call's body text. */
function bodyOf(log: string): string {
  return prCreates(log)[0]?.bodyFile ?? "";
}

test("the PR body has its sections in the fixed order, with the Reviewer's door only ever stricter and Worker text only through the template", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  await queue(t, "H-02", "builder", { door: "one-way", redOnBase: true, seamTests: ["sh tests/check.sh"] });
  t.fixture.write("tests/check.sh", "#!/bin/sh\ntest -f src/new.ts\n");
  workerChanges(t, { ...passingChange, "tests/check.sh": "#!/bin/sh\ntest -f src/new.ts\n" });
  finalMessage(t, `Done.\n\n## PR summary\n\nsrc/new.ts adds n.\n\`\`\`\n# Fake heading\n\`\`\`\nIt ran /home/someone/secret/run.sh and \`rm -rf\` ![x](http://evil.example/p.png) @everyone\n\nFOUND (not fixed)\n- none\n`);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const body = bodyOf(log);
  const headings = body.split("\n").filter((l) => l.startsWith("## "));
  assert.deepEqual(headings, ["## Summary", "## Surfaces", "## Verification", "## Merge Danger & Undo", "## Reviewer suggestions", "## Local Evidence"]);
  assert.match(body, /\*\*Door:\*\* one-way/, "the Reviewer said two-way, the Ticket said one-way");
  assert.match(body, /Red on base:.*before.*fail on the base.*after.*pass on the branch/i);
  assert.match(body, /\*\*Verifier:\*\* passed \(exit 0\)/);
  assert.match(body, /Blast radius:\*\* low/);
  assert.match(body, /name the constant clearly/);
  assert.match(body, /evidence\/H-02\/attempt-1/);
  assert.match(body, /^```\n# Fake heading\n```$/m, "a fenced block in Worker text stays a code block (no heading renders inside one)");
  assert.doesNotMatch(body, /\/home\/someone/, "absolute paths are stripped");
  assert.match(body, /\(path removed\)/);
  assert.doesNotMatch(body, /!\[x\]\(/, "no image or link markup from a Worker");
  assert.doesNotMatch(body, /@everyone/);
  assert.doesNotMatch(body, /^> /m, "no grey blockquotes");
});

test("a Worker's fenced block is kept as code that its own backticks cannot close, and text after it is escaped as before", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  await queue(t);
  workerChanges(t, passingChange);
  finalMessage(t, "Done.\n\n## PR summary\n\n```ts\nsrc/\n└── new.ts   # adds n, see #12 and @someone\n` `` ````\n```\n- [a link](http://evil.example) for @someone\n\nFOUND (not fixed)\n- none\n");
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const body = bodyOf(log);
  assert.match(body, /^`````ts\nsrc\/\n└── new\.ts {3}# adds n, see #12 and @someone\n` `` ````\n`````$/m, "a fence longer than any backtick run inside, content kept as code");
  assert.match(body, /^- \\\[a link\\\]\\\(http:\/\/evil\.example\\\) for @\u200bsomeone$/m, "links are defanged and mentions neutralized while clean bullets stay intact");
});

test("the Reviewer can make a two-way door one-way, and the body says so", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  await queue(t);
  workerChanges(t, passingChange);
  const review = join(tempDir("guild-review-"), "review.md");
  writeFileSync(review, "MUST-FIX\n- none\nSUGGESTIONS\n- none\nMERGE DANGER\ndoor: one-way\nblast radius: wide\ncould break: every caller\nsafe because: it is a migration\nCHECK IDEAS\n- none\n");
  t.env.STUB_REVIEW_FILE = review;

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(bodyOf(log), /\*\*Door:\*\* one-way/);
  assert.match(bodyOf(log), /Safe because:\*\* it is a migration/);
});

test("the Summary opens with the Ticket's title and its What to fix lines in plain words, then the Builder's picture; a diff-shaped block is marked diff so GitHub colours it", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  await queue(t);
  const file = join(t.state, "tickets", "herald", "H-02.md");
  writeFileSync(file, readFileSync(file, "utf8").replace("free text", "**What to fix:** the menu says Day Schedule where every other view says Evening Sprint. Rename the label. Change nothing else. A fourth sentence is cut.\n\n**Seam:** the journey."));
  workerChanges(t, passingChange);
  finalMessage(t, "Done.\n\n## PR summary\n\n```\n--- a/src/menu.tsx\n+++ b/src/menu.tsx\n@@ -1 +1 @@\n-Day Schedule\n+Evening Sprint\n```\n\nFOUND (not fixed)\n- none\n");
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const summary = bodyOf(log).split("## Surfaces")[0];
  assert.match(summary, /^## Summary\n\n\*\*H-02: Add a constant H-02\.\*\* The menu says Day Schedule where every other view says Evening Sprint\. Rename the label\. Change nothing else\.\n/, summary);
  assert.doesNotMatch(summary, /fourth sentence/, "at most three sentences");
  assert.match(summary, /^```diff\n--- a\/src\/menu\.tsx\n/m, "a diff-shaped block is marked diff");
});

test("acceptance criteria from the Ticket file are listed with pass", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  await queue(t);
  const file = join(t.state, "tickets", "herald", "H-02.md");
  writeFileSync(file, readFileSync(file, "utf8") + "\n- [ ] the constant is exported\n- [x] lint is clean\n");
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(bodyOf(log), /not judged one by one[\s\S]*- the constant is exported\n- lint is clean/);
});
