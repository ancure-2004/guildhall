/** What delivery reads before anything leaves (day-4 ticket 10 review): binary files, raw Worker text, local folder paths, and Worker text that would auto-link or close an issue. */
import assert from "node:assert/strict";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test, tempDir } from "../harness.ts";
import { ghCalls, prCreates, privateWords, remoteBranches, withDelivery } from "../delivery-setup.ts";
import { finalMessage, passingChange, queue, runner, setup, workerChanges, type Run } from "../runner-setup.ts";

/** After a Blocked delivery: nothing pushed, no gh call, the copy kept. */
function assertNothingLeft(t: Run, bare: string, log: string): void {
  assert.deepEqual(remoteBranches(t, bare), ["main"]);
  assert.equal(ghCalls(log).length, 0);
  assert.equal(existsSync(join(t.projects, "herald--H-02")), true);
}

/** Drop the Ticket's Issue record, so the PR body has no `Closes #N` of delivery's own: every reference left in it is Worker text. */
function withoutIssue(t: Run): void {
  rmSync(join(t.state, "runs", "H-02", "issue.json"), { force: true });
}

test("a private word inside a binary file (NUL bytes) is found", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  privateWords(t, "bluebird");
  await queue(t);
  workerChanges(t, { ...passingChange, "assets/blob.bin": "\u0000\u0001 made for Bluebird \u0002\n" });
  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - a private word or a local folder path is in assets\/blob\.bin:1 \(commit [0-9a-f]{8}\)/);
  assertNothingLeft(t, bare, log);
});

test("a private word that only the escaping would split (an @ address in the PR summary) is found in the raw Worker text", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  privateWords(t, "jane@acme.example");
  await queue(t);
  workerChanges(t, passingChange);
  finalMessage(t, "Done.\n\n## PR summary\n\nask jane@acme.example about n\n\nFOUND (not fixed)\n- none\n");
  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - a private word or a local folder path is in the Builder's PR summary, line 1/);
  assertNothingLeft(t, bare, log);
});

test("the user's home folder in a changed file Blocks the Ticket, and the folder is not echoed", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  const home = tempDir("guild-user-home-");
  t.env.HOME = home;
  await queue(t);
  workerChanges(t, { "src/new.ts": `export const where = "${home}/notes";\n` });
  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - a private word or a local folder path is in src\/new\.ts \(commit [0-9a-f]{8}\) holds a local folder path/);
  assert.equal(r.stdout.includes(home), false);
  assertNothingLeft(t, bare, log);
});

test("Worker text cannot auto-link an issue or close one: references are broken and closing keywords neutralised", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  await queue(t);
  withoutIssue(t);
  workerChanges(t, passingChange);
  finalMessage(t, "Done.\n\n## PR summary\n\nFixes #12, closes owner/repo#3, resolves https://github.com/o/r/issues/4 and mentions #7\n\nFOUND (not fixed)\n- none\n");
  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready - /);
  const body = prCreates(log)[0].bodyFile ?? "";
  assert.doesNotMatch(body, /#\d/, "no issue reference survives");
  assert.doesNotMatch(body, /\b(fixes|closes|resolves)\s+(#|\S+#|https)/i, "no closing keyword stays attached to a reference");
  assert.match(body, /issues\/4/);
});

test("a file:// path in Worker text is stripped", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  await queue(t);
  workerChanges(t, passingChange);
  finalMessage(t, "Done.\n\n## PR summary\n\nsee file:///srv/data/run.log for n\n\nFOUND (not fixed)\n- none\n");
  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready - /);
  assert.doesNotMatch(prCreates(log)[0].bodyFile ?? "", /srv\/data/);
});

test("a closing keyword on one line and its reference on the next, and GH-<digit>, are neutralised", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  await queue(t);
  withoutIssue(t);
  workerChanges(t, passingChange);
  finalMessage(t, "Done.\n\n## PR summary\n\nCloses\nowner/repo#3 and GH-12 too\n\nFOUND (not fixed)\n- none\n");
  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready - /);
  const body = prCreates(log)[0].bodyFile ?? "";
  assert.doesNotMatch(body, /closes\s+owner\/repo#/i);
  assert.doesNotMatch(body, /GH-\d/);
  assert.doesNotMatch(body, /#\d/);
});
