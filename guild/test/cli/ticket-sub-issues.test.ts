/**
 * A child Ticket's Issue is linked as a sub-issue of its Parent Ticket's Issue (P1.10), through `guild ticket add` and the stub `gh`:
 * the id lookup for the child's Issue, then one sub_issues POST on the parent's Issue. No parent Issue, no link; a failed link warns
 * and the child is still queued.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runGuild, test } from "../harness.ts";
import { privateWords, type GhCall } from "../delivery-setup.ts";
import { setup, today, withOrigin, type Run } from "../runner-setup.ts";

/** A Ticket file for the fixture Project with the given header lines. */
function ticketFile(t: Run, id: string, header: string[]): string {
  const file = join(t.state, "tickets", "herald", `${id}.md`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, ["---", "project: herald", "door: two-way", ...header, "---", `# ${id}: Title`, "", "## What to build", "A constant.", "", "## Out of scope", "Anything else.", ""].join("\n"));
  return file;
}

const WORKER = ["role: builder", "playbook: feature", "model: gemini-4-hydrogen-low", "red-on-base: no", "parent: P1", "blocked-by: none"];

/** Point the stub at a fresh log and return its path; `calls` reads what it recorded. */
function withLog(t: Run): string {
  const log = join(t.state, "..", "gh-sub.jsonl");
  delete t.env.STUB_GH_FAIL;
  t.env.STUB_GH_LOG = log;
  return log;
}

/** The `gh api` calls the stub recorded, each as one line. */
function calls(log: string): string[] {
  if (!existsSync(log)) return [];
  const all = readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as GhCall);
  return all.filter((c) => c.argv[0] === "api").map((c) => c.argv.join(" "));
}

/** The lines `add` printed on stderr besides the add checks' own warnings. */
function linkWarnings(stderr: string): string[] {
  return stderr.split("\n").filter((l) => l !== "" && !l.startsWith("guild ticket add: warning:"));
}

/** The Parent Ticket P1 added, with an origin (so with an Issue) when `withIssue`. */
async function addParent(t: Run, withIssue: boolean): Promise<void> {
  if (withIssue) withOrigin(t);
  const r = await runGuild(["ticket", "add", ticketFile(t, "P1", ["kind: parent", "children:", "  - H-10"])], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
}

test("a child's Issue is linked under its Parent's Issue: the id lookup, then one sub_issues POST", async () => {
  const t = setup();
  privateWords(t, "zzz-no-such-word");
  const log = withLog(t);
  await addParent(t, true);
  const add = await runGuild(["ticket", "add", ticketFile(t, "H-10", WORKER)], { env: t.env });
  assert.equal(add.code, 0, add.stderr);
  assert.deepEqual(linkWarnings(add.stderr), []);
  const api = calls(log);
  assert.equal(api.length, 2);
  assert.match(api[0], /^api repos\/[\w.-]+\/guild-origin-[\w-]+\/issues\/7 --jq \.id$/);
  assert.match(api[1], /^api --method POST repos\/[\w.-]+\/guild-origin-[\w-]+\/issues\/7\/sub_issues -F sub_issue_id=1007$/);
});

test("a child whose Parent has no Issue makes no link and no warning", async () => {
  const t = setup();
  privateWords(t, "zzz-no-such-word");
  const log = withLog(t);
  await addParent(t, false);
  withOrigin(t);
  const add = await runGuild(["ticket", "add", ticketFile(t, "H-10", WORKER)], { env: t.env });
  assert.equal(add.code, 0, add.stderr);
  assert.deepEqual(linkWarnings(add.stderr), []);
  assert.equal(calls(log).length, 0);
});

test("a failed link warns in one line and the child is still queued", async () => {
  const t = setup();
  privateWords(t, "zzz-no-such-word");
  const log = withLog(t);
  await addParent(t, true);
  t.env.STUB_GH_FAIL = "sub-issue";
  const add = await runGuild(["ticket", "add", ticketFile(t, "H-10", WORKER)], { env: t.env });
  assert.equal(add.code, 0, add.stderr);
  assert.match(add.stdout, /Added Ticket H-10 for herald \(queued\), Issue #7/);
  assert.equal(linkWarnings(add.stderr).length, 1, add.stderr);
  assert.match(linkWarnings(add.stderr)[0], /^could not link Issue #7 under #7: .*sub-issue refused/);
  assert.equal(calls(log).filter((a) => a.includes("--method")).length, 1);
  assert.match((await today(t.env, "herald")).all, /H-10/);
});
