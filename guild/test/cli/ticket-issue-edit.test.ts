/**
 * The Issue kept in step with its Ticket (day 6, C5.2), through `guild ticket add` and `guild run` with the stub `gh`: issue.json keeps the
 * sha256 of the Ticket file the Issue was written from, and the Runner, starting a Ticket whose file has changed since, rewrites the Issue
 * (`gh issue edit`) before any Worker starts and records the new hash. An unchanged file, or a record with no hash, is left alone; an edit
 * that adds a private word Blocks the Ticket with an `issue:` reason and edits nothing.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir, test } from "../harness.ts";
import { privateWords, type GhCall } from "../delivery-setup.ts";
import { outcomes, passingChange, queue, runner, setup, withOrigin, workerChanges, type Run } from "../runner-setup.ts";

/** A Project with an origin and the stub `gh` logging (not failing), the given private words, and Ticket H-02 queued with its Issue. */
async function queued(...words: string[]): Promise<{ t: Run; log: string; file: string }> {
  const t = setup();
  withOrigin(t);
  const log = join(tempDir("guild-gh-edit-"), "gh.jsonl");
  delete t.env.STUB_GH_FAIL;
  t.env.STUB_GH_LOG = log;
  t.env.STUB_WORK_LOG = join(tempDir("guild-work-"), "work.log");
  privateWords(t, "zzz-no-such-word", ...words);
  await queue(t);
  workerChanges(t, passingChange);
  return { t, log, file: join(t.state, "tickets", "herald", "H-02.md") };
}

/** The record of H-02's Issue. */
function record(t: Run): { number?: number; url?: string; hash?: string } {
  return JSON.parse(readFileSync(join(t.state, "runs", "H-02", "issue.json"), "utf8")) as { number?: number; url?: string; hash?: string };
}

/** Every `issue edit` call the stub recorded. */
function issueEdits(log: string): GhCall[] {
  if (!existsSync(log)) return [];
  return readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as GhCall).filter((c) => c.argv[0] === "issue" && c.argv[1] === "edit");
}

/** When the stub Adapter started H-02's Worker (ms), from STUB_WORK_LOG. */
function workerStart(t: Run): number {
  const line = readFileSync(t.env.STUB_WORK_LOG, "utf8").split("\n").find((l) => l.startsWith("start H-02 "));
  assert.ok(line !== undefined, "the Worker started");
  return Number(line.split(" ")[2]);
}

const sha = (text: string) => createHash("sha256").update(text).digest("hex");

test("guild ticket add records the sha256 of the Ticket file in issue.json", async () => {
  const { t, file } = await queued();
  assert.equal(record(t).hash, sha(readFileSync(file, "utf8")));
  assert.equal(record(t).number, 7);
});

test("a Ticket edited after add: one gh issue edit with the new title and body, before the Worker starts, and a new hash", async () => {
  const { t, log, file } = await queued();
  const before = record(t);
  writeFileSync(file, readFileSync(file, "utf8").replace("# H-02: Add a constant", "# H-02: Add two constants"));

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const edits = issueEdits(log);
  assert.equal(edits.length, 1, r.stdout);
  const argv = edits[0].argv;
  assert.equal(argv[2], "7");
  assert.match(argv[argv.indexOf("--repo") + 1] ?? "", /^[\w.-]+\/guild-origin-[\w-]+$/);
  assert.equal(argv[argv.indexOf("--title") + 1], "Add two constants H-02");
  assert.equal(argv[argv.indexOf("--body-file") + 1], "-");
  assert.match(edits[0].stdin, /free text/);
  assert.ok((edits[0].at ?? Infinity) < workerStart(t), "the Issue is rewritten before the Worker starts");
  const after = record(t);
  assert.equal(after.hash, sha(readFileSync(file, "utf8")));
  assert.notEqual(after.hash, before.hash);
  assert.equal(after.number, before.number);
  assert.equal(after.url, before.url);
});

test("an unedited Ticket: no gh issue edit", async () => {
  const { t, log } = await queued();
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  workerStart(t);
  assert.equal(issueEdits(log).length, 0);
});

test("an issue.json with no hash (an older Ticket): no gh issue edit, even when the file changed", async () => {
  const { t, log, file } = await queued();
  const { number, url } = record(t);
  writeFileSync(join(t.state, "runs", "H-02", "issue.json"), JSON.stringify({ number, url }) + "\n");
  writeFileSync(file, readFileSync(file, "utf8").replace("# H-02: Add a constant", "# H-02: Add two constants"));
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  workerStart(t);
  assert.equal(issueEdits(log).length, 0);
});

test("an edit that adds a private word Blocks the Ticket with an issue: reason, no Attempt and no gh issue edit", async () => {
  const { t, log, file } = await queued("acme-clinic");
  const before = record(t);
  writeFileSync(file, readFileSync(file, "utf8").replace("free text", "free text for acme-clinic"));
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - issue: a private word is in the Issue/);
  assert.doesNotMatch(r.stdout, /acme-clinic/, "the word itself is never printed");
  assert.equal(issueEdits(log).length, 0);
  assert.equal(existsSync(t.env.STUB_WORK_LOG), false, "no Worker started");
  const [line] = outcomes(t);
  assert.equal(line.state, "blocked");
  assert.match(String(line.reason), /^issue: /);
  assert.equal(line.attempts, 0);
  assert.deepEqual(record(t), before, "issue.json is left as it was");
});
