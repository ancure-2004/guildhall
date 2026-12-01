import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, runGuild, tempDir } from "../harness.ts";

/** A temporary Home state folder and Backlog file; never the Home's real state/ or backlog/. */
function setup(): { state: string; env: Record<string, string> } {
  const state = tempDir("guild-state-");
  const backlog = join(tempDir("guild-backlog-"), "backlog.md");
  return { state, env: { GUILD_STATE: state, GUILD_BACKLOG: backlog } };
}

/** A private words list file holding `lines`. */
function wordsFile(lines: string[]): string {
  const file = join(tempDir("guild-words-"), "private-words");
  writeFileSync(file, lines.join("\n") + "\n");
  return file;
}

const VALID_HEADER = [
  "project: herald",
  "role: builder",
  "playbook: bug-fix",
  "model: gemini-4-hydrogen-low",
  "door: two-way",
  "red-on-base: yes",
  "seam-tests:",
  "  - pytest tests/backend/test_x.py::test_y",
];

function writeTicket(state: string, folder: string, name: string, header: string[] | null, content: string): string {
  const path = join(state, "tickets", folder, name);
  mkdirSync(dirname(path), { recursive: true });
  const front = header === null ? "" : `---\n${header.join("\n")}\n---\n`;
  writeFileSync(path, `${front}${content}`);
  return path;
}

test("guild ticket issue formats body following template in order, omitting missing sections", async () => {
  const { state, env } = setup();
  const content = [
    "# H-02-add-lead: Add lead form",
    "",
    "## Seams",
    "- `pytest tests/test_lead.py`: catches missing lead",
    "",
    "## Acceptance criteria",
    "- [ ] Form submits successfully",
    "",
    "## What to build",
    "A lead form on the home page.",
    "",
    "## Out of scope",
    "Payment integration.",
    "",
    "## Follow the pattern in",
    "`herald/lead.py`",
    "",
  ].join("\n");

  const file = writeTicket(state, "herald", "H-02-add-lead.md", VALID_HEADER, content);
  const r = await runGuild(["ticket", "issue", file], { env });
  assert.equal(r.code, 0, r.stderr);

  const lines = r.stdout.split("\n");
  assert.equal(lines[0], "Add lead form", "the id is stripped from the Issue title and the first letter capitalised");
  assert.equal(lines[1], "");
  assert.equal(lines[2], "Ticket: H-02-add-lead", "the Ticket id is the first body line");
  assert.equal(lines[3], "");

  const body = lines.slice(2).join("\n");

  const whatIdx = body.indexOf("## What to build");
  const criteriaIdx = body.indexOf("## Acceptance criteria");
  const seamsIdx = body.indexOf("## Seams (tests to write: each fails on main and passes on your branch)");
  const verifyIdx = body.indexOf("## How to verify");
  const patternIdx = body.indexOf("## Follow the pattern in");
  const filesIdx = body.indexOf("## Files");
  const scopeIdx = body.indexOf("## Out of scope");
  const footerIdx = body.indexOf("---");

  assert.ok(whatIdx !== -1, "What to build present");
  assert.ok(criteriaIdx !== -1, "Acceptance criteria present");
  assert.ok(seamsIdx !== -1, "Seams present");
  assert.ok(verifyIdx !== -1, "How to verify present");
  assert.ok(patternIdx !== -1, "Follow the pattern in present");
  assert.ok(filesIdx !== -1, "Files present");
  assert.ok(scopeIdx !== -1, "Out of scope present");
  assert.ok(footerIdx !== -1, "Footer present");

  assert.ok(whatIdx < criteriaIdx, "What to build before Acceptance criteria");
  assert.ok(criteriaIdx < seamsIdx, "Acceptance criteria before Seams");
  assert.ok(seamsIdx < verifyIdx, "Seams before How to verify");
  assert.ok(verifyIdx < patternIdx, "How to verify before Follow the pattern in");
  assert.ok(patternIdx < filesIdx, "Follow the pattern in before Files");
  assert.ok(filesIdx < scopeIdx, "Files before Out of scope");
  assert.ok(scopeIdx < footerIdx, "Out of scope before footer");

  assert.ok(!body.includes("## Why"), "Missing section (Why) is left out");

  assert.ok(body.includes("`./setup`, then `./verify` (one journey: `VERIFY_JOURNEYS=<feature> ./verify`); lint one file: `checks/lint <file>`"));
  assert.ok(body.includes("May touch: **. Never: **/eslint.config.*"));
  assert.ok(body.includes("Door: two-way · Ticket H-02-add-lead · push only `guild/H-02-add-lead` · end with `GUILD-DONE`"));
});

test("an older Ticket with an empty body outputs the title and empty body", async () => {
  const { state, env } = setup();
  const file = writeTicket(state, "herald", "H-01.md", VALID_HEADER, "# H-01: Bare ticket\n");
  const r = await runGuild(["ticket", "issue", file], { env });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout, "Bare ticket\n\nTicket: H-01\n");
});

test("an older Ticket without template sections keeps whole text after front matter as body", async () => {
  const { state, env } = setup();
  const file = writeTicket(state, "herald", "H-03.md", VALID_HEADER, "# H-03: Freeform ticket\n\nSome freeform description text.\n");
  const r = await runGuild(["ticket", "issue", file], { env });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout, "Freeform ticket\n\nTicket: H-03\n\nSome freeform description text.\n");
});

test("the Issue title keeps a heading without the id as is, capitalising its first letter; a prefix that is not the file id stays", async () => {
  const { state, env } = setup();
  const c = "## What to build\nTask.\n";
  const cut = writeTicket(state, "herald", "C3.5.md", VALID_HEADER, "# C3.5: stop a Cloud Worker that loops\n\n" + c);
  const r1 = await runGuild(["ticket", "issue", cut], { env });
  assert.equal(r1.code, 0, r1.stderr);
  assert.equal(r1.stdout.split("\n")[0], "Stop a Cloud Worker that loops");
  assert.equal(r1.stdout.split("\n")[2], "Ticket: C3.5");
  const lower = writeTicket(state, "herald", "H-07.md", VALID_HEADER, "# lowercase start\n\n" + c);
  const r2 = await runGuild(["ticket", "issue", lower], { env });
  assert.equal(r2.stdout.split("\n")[0], "Lowercase start");
  const other = writeTicket(state, "herald", "H-10.md", VALID_HEADER, "# H-09: other id\n\n" + c);
  const r3 = await runGuild(["ticket", "issue", other], { env });
  assert.equal(r3.stdout.split("\n")[0], "H-09: other id");
});

test("a private word in the title or body is refused with exit 1 and stderr message", async () => {
  const words = wordsFile(["Acme Corp", "secret-key"]);
  const { state, env } = setup();
  const envWithWords = { ...env, GUILD_PRIVATE_WORDS: words };

  const titleFile = writeTicket(state, "herald", "H-04.md", VALID_HEADER, "# H-04: Acme Corp task\n\n## What to build\nBuild it.\n");
  const rTitle = await runGuild(["ticket", "issue", titleFile], { env: envWithWords });
  assert.equal(rTitle.code, 1);
  assert.equal(rTitle.stdout, "");
  assert.equal(rTitle.stderr.trim(), "guild ticket issue: a private word is in the Issue (title)");

  const bodyFile = writeTicket(state, "herald", "H-05.md", VALID_HEADER, "# H-05: Clean title\n\n## What to build\nHere is secret-key in body.\n");
  const rBody = await runGuild(["ticket", "issue", bodyFile], { env: envWithWords });
  assert.equal(rBody.code, 1);
  assert.equal(rBody.stdout, "");
  assert.match(rBody.stderr.trim(), /^guild ticket issue: a private word is in the Issue \(body line \d+\)$/);

  const missingWords = join(tempDir("guild-missing-words-"), "none");
  const rNoList = await runGuild(["ticket", "issue", bodyFile], { env: { ...env, GUILD_PRIVATE_WORDS: missingWords } });
  assert.equal(rNoList.code, 0);
  assert.ok(rNoList.stdout.includes("Clean title"));
  assert.match(rNoList.stderr, /^guild privacy-check: no private list at /);
});

test("guild today shows #N after a Ticket's id when issue.json exists, nothing when missing or unreadable", async () => {
  const { state, env } = setup();
  const file = writeTicket(state, "herald", "H-06.md", VALID_HEADER, "# H-06: Issue ticket\n\n## What to build\nTask.\n");
  const add = await runGuild(["ticket", "add", file], { env });
  assert.equal(add.code, 0, add.stderr);

  const todayBefore = await runGuild(["today"], { env });
  assert.equal(todayBefore.code, 0);
  assert.match(todayBefore.stdout, /queued +ticket +H-06  +H-06: Issue ticket/);

  const runDir = join(state, "runs", "H-06");
  mkdirSync(runDir, { recursive: true });
  writeFileSync(join(runDir, "issue.json"), JSON.stringify({ number: 99 }));

  const todayWithIssue = await runGuild(["today"], { env });
  assert.equal(todayWithIssue.code, 0);
  assert.match(todayWithIssue.stdout, /queued +ticket +H-06 #99 +H-06: Issue ticket/);

  writeFileSync(join(runDir, "issue.json"), "invalid json");
  const todayCorrupt = await runGuild(["today"], { env });
  assert.equal(todayCorrupt.code, 0);
  assert.match(todayCorrupt.stdout, /queued +ticket +H-06  +H-06: Issue ticket/);
});

test("guild --help lists ticket issue", async () => {
  const r = await runGuild(["--help"]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /ticket add <file> \| ticket issue <file> \| ticket close/);
});
