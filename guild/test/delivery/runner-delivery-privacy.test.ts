/** Delivery's privacy check (day-4 ticket 10): a word from the private list in the diff, a file name or the body Blocks the Ticket before anything leaves the machine. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "../harness.ts";
import { ghCalls, privateWords, remoteBranches, withDelivery } from "../delivery-setup.ts";
import { finalMessage, outcomes, passingChange, queue, runner, setup, workerChanges, type Run } from "../runner-setup.ts";

/** What a Blocked delivery must leave behind: nothing pushed, no gh call, the copy kept, the reason free of the word. */
function assertNothingLeft(t: Run, bare: string, log: string, word: string, r: { stdout: string }): void {
  assert.deepEqual(remoteBranches(t, bare), ["main"], "nothing was pushed");
  assert.equal(ghCalls(log).length, 0, "gh was never called");
  assert.equal(existsSync(join(t.projects, "herald--H-02")), true, "the copy is kept");
  const out = outcomes(t)[0];
  assert.equal(out.state, "blocked");
  const everything = JSON.stringify(out) + r.stdout + readFileSync(join(t.state, "outcomes.jsonl"), "utf8");
  assert.equal(everything.toLowerCase().includes(word), false, "the private word is never echoed");
}

test("a private word in a changed file Blocks the Ticket with the file and line; nothing is pushed or opened", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  privateWords(t, "bluebird");
  await queue(t);
  workerChanges(t, { "src/new.ts": "export const a = 1;\n// for Bluebird Inc\n" });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - a private word or a local folder path is in src\/new\.ts:2 \(commit [0-9a-f]{8}\); nothing pushed, nothing opened/);
  assertNothingLeft(t, bare, log, "bluebird", r);
});

test("a private word in a file name Blocks the Ticket and the name is not printed", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  privateWords(t, "bluebird");
  await queue(t);
  workerChanges(t, { "src/bluebird.ts": "export const a = 1;\n" });

  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - a private word or a local folder path is in the name of file #1 in commit/);
  assertNothingLeft(t, bare, log, "bluebird", r);
});

test("a private word in the Builder's PR summary (the body) Blocks the Ticket", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  privateWords(t, "bluebird");
  await queue(t);
  workerChanges(t, passingChange);
  finalMessage(t, "Done.\n\n## PR summary\n\nadds n for the Bluebird client\n\nFOUND (not fixed)\n- none\n");

  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - a private word or a local folder path is in the Builder's PR summary, line 1/);
  assertNothingLeft(t, bare, log, "bluebird", r);
});

test("with no private list the Ticket is delivered and the run prints the same warning privacy-check does", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  t.env.GUILD_PRIVATE_WORDS = join(t.state, "no-such-list");
  await queue(t);
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: guild privacy-check: no private list at .*no-such-list, so nothing checked/);
  assert.match(r.stdout, /H-02: ready - /);
  assert.equal(ghCalls(log).filter((c) => c.argv[1] === "create").length, 1);
});
