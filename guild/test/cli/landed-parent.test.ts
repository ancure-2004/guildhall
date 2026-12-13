/**
 * Auto-closing Parent Tickets and their GitHub Issues (landed.ts, delivery/issue.ts) at the `guild today` Seam,
 * with the stub `gh` (fixtures/stub-gh.ts).
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runGuild, test } from "../harness.ts";
import { flagValue, ghCalls, withDelivery, type GhCall } from "../delivery-setup.ts";
import { setup, tasksAxi, today, type Run } from "../runner-setup.ts";

/** Write a Parent Ticket or child Ticket file in the state folder and add it with `guild ticket add`. */
async function addTicket(t: Run, id: string, header: string[], title = "Title"): Promise<void> {
  const file = join(t.state, "tickets", "herald", `${id}.md`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, ["---", "project: herald", "door: two-way", ...header, "---", `# ${id}: ${title}`, "", "## What to build", "Work.", "", "## Out of scope", "Other.", ""].join("\n"));
  const r = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
}

const CHILD_HEADER = ["role: builder", "playbook: feature", "model: gemini-4-hydrogen-low", "red-on-base: no"];

/** Every `issue close` call the stub `gh` recorded. */
function issueCloses(log: string): GhCall[] {
  return ghCalls(log).filter((c) => c.argv[0] === "issue" && c.argv[1] === "close");
}

/** Mark an added Ticket Ready with a PR link in the Backlog, as delivery would have left it. */
function markReady(t: Run, id: string, prNumber: number): void {
  tasksAxi(t.env.GUILD_BACKLOG, "hold", id, "--kind", "external", "--reason", `Ready: https://github.com/stub-owner/stub-repo/pull/${prNumber}`);
}

test("a brand-new Parent Ticket whose children have not been added yet is not closed by guild today", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  await addTicket(t, "auth-fix", ["kind: parent", "children:", "  - auth-fix.1", "  - auth-fix.2"], "Fix auth");

  const board = await today(t.env, "herald");
  assert.match(board.section, /held +ticket +auth-fix #7/);
  assert.equal(issueCloses(log).length, 0);
});

test("when 1 of 2 children lands, the Parent Ticket and its GitHub Issue stay open; when the 2nd lands, both close", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  await addTicket(t, "auth-fix", ["kind: parent", "children:", "  - auth-fix.1", "  - auth-fix.2"], "Fix auth");
  await addTicket(t, "auth-fix.1", [...CHILD_HEADER, "parent: auth-fix", "blocked-by: none"], "First slice");
  await addTicket(t, "auth-fix.2", [...CHILD_HEADER, "parent: auth-fix", "blocked-by: none"], "Second slice");

  markReady(t, "auth-fix.1", 7);
  t.env.STUB_GH_PR_STATE = "merged";
  t.env.STUB_GH_MERGED_AT = "2026-11-20T10:00:00.000Z";

  const first = await today(t.env, "herald");
  assert.match(first.section, /held +ticket +auth-fix #7/);
  assert.match(first.section, /queued +ticket +auth-fix\.2 #7/);
  assert.doesNotMatch(first.section, /auth-fix\.1/);
  assert.equal(issueCloses(log).length, 0);

  markReady(t, "auth-fix.2", 8);
  const second = await today(t.env, "herald");
  assert.equal(second.section, "", "Parent Ticket and last child should both be closed");
  assert.match(second.all, /^auth-fix: Parent Ticket closed \(all 2 children landed\)$/m);

  const closes = issueCloses(log);
  assert.equal(closes.length, 1);
  assert.equal(closes[0].argv[2], "7");
  assert.match(flagValue(closes[0], "--repo") ?? "", /^[\w.-]+\/guild-origin-[\w-]+$/);
  assert.equal(flagValue(closes[0], "--comment"), "All child Tickets landed.");

  const again = await today(t.env, "herald");
  assert.equal(again.section, "");
  assert.equal(issueCloses(log).length, 1, "closed Parent Ticket is not closed again");
});

test("a Parent Ticket stays open if 1 child landed while the 2nd child has not been added yet", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  await addTicket(t, "auth-fix", ["kind: parent", "children:", "  - auth-fix.1", "  - auth-fix.2"], "Fix auth");
  await addTicket(t, "auth-fix.1", [...CHILD_HEADER, "parent: auth-fix", "blocked-by: none"], "First slice");

  markReady(t, "auth-fix.1", 7);
  t.env.STUB_GH_PR_STATE = "merged";

  const board = await today(t.env, "herald");
  assert.match(board.section, /held +ticket +auth-fix #7/);
  assert.equal(issueCloses(log).length, 0);
});

test("when closing the GitHub Issue fails, the Parent Ticket stays open and one clear line explains why; next today retries", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  await addTicket(t, "auth-fix", ["kind: parent", "children:", "  - auth-fix.1", "  - auth-fix.2"], "Fix auth");
  await addTicket(t, "auth-fix.1", [...CHILD_HEADER, "parent: auth-fix", "blocked-by: none"], "First slice");
  await addTicket(t, "auth-fix.2", [...CHILD_HEADER, "parent: auth-fix", "blocked-by: none"], "Second slice");

  markReady(t, "auth-fix.1", 7);
  markReady(t, "auth-fix.2", 8);
  t.env.STUB_GH_PR_STATE = "merged";
  t.env.STUB_GH_FAIL = "issue-close";

  const failed = await today(t.env, "herald");
  assert.match(failed.section, /held +ticket +auth-fix #7/);
  const problemLines = failed.all.split("\n").filter((l) => l.includes("could not close Parent Ticket auth-fix"));
  assert.equal(problemLines.length, 1);
  assert.match(problemLines[0], /could not close Parent Ticket auth-fix Issue: gh issue close #7 failed: .*issue close refused/);
  assert.equal(issueCloses(log).length, 1);

  delete t.env.STUB_GH_FAIL;
  const retried = await today(t.env, "herald");
  assert.equal(retried.section, "");
  assert.match(retried.all, /^auth-fix: Parent Ticket closed \(all 2 children landed\)$/m);
  assert.equal(issueCloses(log).length, 2);
  assert.equal(existsSync(join(t.state, "runs", "auth-fix", "issue.json")), true);
});

test("an already-closed GitHub Issue still lets guild today close the Parent Ticket", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  await addTicket(t, "auth-fix", ["kind: parent", "children:", "  - auth-fix.1"], "Fix auth");
  await addTicket(t, "auth-fix.1", [...CHILD_HEADER, "parent: auth-fix", "blocked-by: none"], "Only slice");

  markReady(t, "auth-fix.1", 7);
  t.env.STUB_GH_PR_STATE = "merged";
  t.env.STUB_GH_FAIL = "issue-close-already";

  const board = await today(t.env, "herald");
  assert.equal(board.section, "");
  assert.match(board.all, /^auth-fix: Parent Ticket closed \(all 1 children landed\)$/m);
  assert.equal(issueCloses(log).length, 1);
});
