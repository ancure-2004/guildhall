/**
 * Follow-up Tickets (day-4 ticket 11), at the `guild run` Seam: a Ticket whose header says `continues: <ready ticket>` works on that
 * Ticket's pushed branch, and its push updates the same PR (a comment on it, through the stub gh), never opening a second one.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, test, tempDir } from "../harness.ts";
import { flagValue, ghCalls, prCreates, remoteBranches, withDelivery } from "../delivery-setup.ts";
import { outcomes, passingChange, queue, runner, setup, today, workerChanges, type Run } from "../runner-setup.ts";

const PR = "https://github.com/stub-owner/stub-repo/pull/7";

/** H-02 delivered (Ready), with its bare origin and the stub gh's log. */
async function readyParent(): Promise<{ t: Run; bare: string; log: string }> {
  const t = setup();
  const { bare, log } = withDelivery(t);
  await queue(t);
  workerChanges(t, passingChange);
  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready/);
  return { t, bare, log };
}

test("a follow-up works on the parent's pushed branch and its push updates the same PR: no second PR, the parent stays Ready, the follow-up is Ready with the same link", async () => {
  const { t, bare, log } = await readyParent();
  const parentTip = t.fixture.git("-C", bare, "rev-parse", "feat/add-a-constant-h-02");
  await queue(t, "H-03", "builder", { continues: "H-02" });
  workerChanges(t, { "src/more.ts": "export const m = 3;\n" }, "H-03");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-03: copy .* \(base [0-9a-f]{8} from feat\/add-a-constant-h-02 on origin/);
  assert.match(r.stdout, new RegExp(`H-03: ready - ${PR.replaceAll("/", "\\/")}`));
  assert.deepEqual(remoteBranches(t, bare), ["feat/add-a-constant-h-02", "main"], "no branch of its own");
  assert.equal(t.fixture.git("-C", bare, "show", "feat/add-a-constant-h-02:src/more.ts"), "export const m = 3;");
  assert.equal(t.fixture.git("-C", bare, "show", "feat/add-a-constant-h-02:src/new.ts"), "export const n = 2;", "the parent's work is still there");
  t.fixture.git("-C", bare, "merge-base", "--is-ancestor", parentTip, "feat/add-a-constant-h-02");
  assert.equal(prCreates(log).length, 1, "no second PR");
  const comments = ghCalls(log).filter((c) => c.argv[0] === "pr" && c.argv[1] === "comment");
  assert.equal(comments.length, 1);
  assert.equal(comments[0].argv[2], PR);
  assert.match(flagValue(comments[0], "--body-file") ?? "", /pr-body\.md$/);
  assert.match(comments[0].bodyFile ?? "", /## Summary/);
  assert.equal(ghCalls(log).some((c) => c.argv.includes("merge")), false);
  assert.equal(existsSync(join(t.projects, "herald--H-03")), false, "its copy is deleted once the PR is updated");

  const board = await today(t.env, "herald");
  assert.match(board.section, /ready +ticket +H-02 /);
  assert.match(board.section, /ready +ticket +H-03 /);
  const last = outcomes(t).at(-1);
  assert.equal(last?.ticket, "H-03");
  assert.equal(last?.state, "ready");
  assert.equal(last?.pr, PR);
});

test("a follow-up's base is the parent's pushed tip: what the parent did is not in its diff, and a change outside its own work is not blamed on it", async () => {
  const { t, bare } = await readyParent();
  const parentTip = t.fixture.git("-C", bare, "rev-parse", "feat/add-a-constant-h-02");
  await queue(t, "H-03", "builder", { continues: "H-02" });
  workerChanges(t, { "src/more.ts": "export const m = 3;\n" }, "H-03");
  await runner(t);
  const files = t.fixture.git("-C", bare, "diff", "--name-only", `${parentTip}..feat/add-a-constant-h-02`);
  assert.equal(files, "src/more.ts");
});

test("a follow-up of a Ticket that is not Ready or not in the Backlog is refused by guild ticket add with one line", async () => {
  const t = setup();
  withDelivery(t);
  await queue(t, "H-02");
  const file = join(t.state, "tickets", "herald", "H-03.md");
  mkdirSync(join(t.state, "tickets", "herald"), { recursive: true });
  writeFileSync(file, ["---", "project: herald", "role: builder", "playbook: feature", "model: gemini-4-hydrogen-low", "door: two-way", "red-on-base: no", "continues: H-02", "---", "# H-03: More", ""].join("\n"));
  const add = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(add.code, 1);
  assert.match(add.stderr, /continues: H-02 is not Ready \(it is queued\), so there is no open PR to update\n?$/);

  writeFileSync(file, readFileSync(file, "utf8").replace("continues: H-02", "continues: H-99"));
  const unknown = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(unknown.code, 1);
  assert.match(unknown.stderr, /continues: H-99 is not a Ticket in the Backlog/);
});

test("a follow-up is Blocked when the parent's branch moved on GitHub since it was delivered: nothing is cloned, pushed or commented", async () => {
  const { t, bare, log } = await readyParent();
  const work = join(tempDir("guild-moved-"), "w");
  t.fixture.git("clone", "-q", "-b", "feat/add-a-constant-h-02", bare, work);
  writeFileSync(join(work, "other.txt"), "someone else\n");
  t.fixture.git("-C", work, "add", "-A");
  t.fixture.git("-C", work, "commit", "-q", "-m", "pushed by hand");
  t.fixture.git("-C", work, "push", "-q", "origin", "feat/add-a-constant-h-02");
  const moved = t.fixture.git("-C", bare, "rev-parse", "feat/add-a-constant-h-02");
  await queue(t, "H-03", "builder", { continues: "H-02" });
  workerChanges(t, { "src/more.ts": "export const m = 3;\n" }, "H-03");

  const r = await runner(t);
  assert.match(r.stdout, /H-03: blocked - the parent's branch feat\/add-a-constant-h-02 moved on GitHub since it was delivered; check it by hand/);
  assert.equal(existsSync(join(t.projects, "herald--H-03")), false);
  assert.equal(t.fixture.git("-C", bare, "rev-parse", "feat/add-a-constant-h-02"), moved);
  assert.equal(ghCalls(log).some((c) => c.argv[1] === "comment"), false);
});

/** Since guild run lands merged PRs when it starts, a parent whose PR was merged is Landed (done) before its follow-up runs, so the follow-up is refused there; delivery's own last-moment check of the PR is not reached by this test. */
test("a follow-up is Blocked, with nothing pushed or commented, when the parent's PR is no longer open", async () => {
  const { t, bare, log } = await readyParent();
  const tip = t.fixture.git("-C", bare, "rev-parse", "feat/add-a-constant-h-02");
  await queue(t, "H-03", "builder", { continues: "H-02" });
  workerChanges(t, { "src/more.ts": "export const m = 3;\n" }, "H-03");
  t.env.STUB_GH_PR_STATE = "merged";

  const r = await runner(t);
  assert.match(r.stdout, /H-03: blocked - continues: H-02 is not Ready \(it is done\), so there is no open PR to update/);
  assert.equal(t.fixture.git("-C", bare, "rev-parse", "feat/add-a-constant-h-02"), tip);
  assert.equal(ghCalls(log).some((c) => c.argv[1] === "comment"), false);
});
