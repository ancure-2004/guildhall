/**
 * The Ticket's Issue (day 6, C1; ADR 0010), through `guild ticket add`: for a Project whose Master's copy has an `origin`, the add
 * writes the Issue on GitHub (`gh issue create`, the stub `gh` here) with the text `guild ticket issue` prints, after the
 * private-words check, records its number in `runs/<ticket>/issue.json`, and `guild today` shows `#N`. No `origin`, no Issue.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runGuild, test } from "../harness.ts";
import { ghCalls, privateWords, type GhCall } from "../delivery-setup.ts";
import { setup, today, withOrigin, type Run } from "../runner-setup.ts";

/** A Ticket file for the fixture Project, `extra` appended to its text. */
function ticketFile(t: Run, id: string, extra = ""): string {
  const file = join(t.state, "tickets", "herald", `${id}.md`);
  mkdirSync(dirname(file), { recursive: true });
  const header = ["---", "project: herald", "role: builder", "playbook: feature", "model: gemini-4-hydrogen-low", "door: two-way", "red-on-base: no", "---"];
  writeFileSync(file, [...header, `# ${id}: Add a constant`, "", "## What to build", `A constant.${extra}`, "", "## Out of scope", "Anything else.", ""].join("\n"));
  return file;
}

/** The stub's log, with `gh` no longer failing. */
function withGh(t: Run): string {
  const log = join(t.state, "..", "gh-issue.jsonl");
  delete t.env.STUB_GH_FAIL;
  t.env.STUB_GH_LOG = log;
  return log;
}

/** Every `issue create` call the stub recorded (ghCalls leaves the Issue out, as it is not delivery). */
function issueCreates(log: string): GhCall[] {
  if (!existsSync(log)) return [];
  return readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as GhCall).filter((c) => c.argv[0] === "issue" && c.argv[1] === "create");
}

test("a Ticket for a Project with an origin gets its Issue: the printed text, the Ticket's title, its number in issue.json and #N in guild today", async () => {
  const t = setup();
  withOrigin(t);
  const log = withGh(t);
  privateWords(t, "zzz-no-such-word");
  const file = ticketFile(t, "H-02");
  const printed = await runGuild(["ticket", "issue", file], { env: t.env });
  assert.equal(printed.code, 0, printed.stderr);
  const add = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(add.code, 0, add.stderr);
  assert.match(add.stdout, /Issue #7/);
  const creates = issueCreates(log);
  assert.equal(creates.length, 1);
  const argv = creates[0].argv;
  assert.match(argv[argv.indexOf("--repo") + 1] ?? "", /^[\w.-]+\/guild-origin-[\w-]+$/);
  assert.equal(argv[argv.indexOf("--title") + 1], "Add a constant");
  assert.match(creates[0].stdin, /^Ticket: H-02\n\n/, "the body opens with the Ticket id");
  assert.equal(`Add a constant\n\n${creates[0].stdin}`, printed.stdout.replace(/\n$/, ""), "the Issue body is the text guild ticket issue prints");
  assert.equal((JSON.parse(readFileSync(join(t.state, "runs", "H-02", "issue.json"), "utf8")) as { number: number }).number, 7);
  assert.match((await today(t.env, "herald")).section, /H-02 #7/);
  assert.equal(ghCalls(log).length, 0, "the shared delivery helper leaves the Issue call out");
});

test("a private word in the Ticket refuses the add: no gh call, no Backlog entry", async () => {
  const t = setup();
  withOrigin(t);
  const log = withGh(t);
  privateWords(t, "acme-clinic");
  const add = await runGuild(["ticket", "add", ticketFile(t, "H-03", " For acme-clinic.")], { env: t.env });
  assert.equal(add.code, 1);
  assert.match(add.stderr, /private word/);
  assert.doesNotMatch(add.stderr, /acme-clinic/, "the word itself is never printed");
  assert.equal(issueCreates(log).length, 0);
  assert.doesNotMatch((await today(t.env, "herald")).all, /H-03/);
});

test("a Project with no origin gets no Issue, and the Ticket is queued as before", async () => {
  const t = setup();
  const log = withGh(t);
  const add = await runGuild(["ticket", "add", ticketFile(t, "H-04")], { env: t.env });
  assert.equal(add.code, 0, add.stderr);
  assert.equal(issueCreates(log).length, 0);
  assert.equal(existsSync(join(t.state, "runs", "H-04", "issue.json")), false);
  assert.match((await today(t.env, "herald")).section, /queued +ticket +H-04 /);
});

test("gh failing to make the Issue refuses the add, saying so, and adds nothing to the Backlog", async () => {
  const t = setup();
  withOrigin(t);
  withGh(t);
  t.env.STUB_GH_FAIL = "issue-create";
  const add = await runGuild(["ticket", "add", ticketFile(t, "H-05")], { env: t.env });
  assert.equal(add.code, 1);
  assert.match(add.stderr, /could not create the Ticket's Issue/);
  assert.doesNotMatch((await today(t.env, "herald")).all, /H-05/);
});
