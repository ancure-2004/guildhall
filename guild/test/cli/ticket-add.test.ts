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

/** A valid header, one field per line; tests break it on purpose. */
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

/** Write a Ticket file under state/tickets/<folder>/ and return its path. */
function writeTicket(state: string, folder: string, name: string, header: string[] | null, title = "H-02: Short title"): string {
  const path = join(state, "tickets", folder, name);
  mkdirSync(dirname(path), { recursive: true });
  const front = header === null ? "" : `---\n${header.join("\n")}\n---\n`;
  writeFileSync(path, `${front}# ${title}\nfree text...\n`);
  return path;
}

/** The first output line of a refusal, which must be the only stderr line. */
function assertRefused(r: { code: number | null; stdout: string; stderr: string }, reason: RegExp): void {
  assert.equal(r.code, 1, r.stderr);
  assert.equal(r.stdout, "");
  assert.equal(r.stderr.trimEnd().split("\n").length, 1, r.stderr);
  assert.match(r.stderr, /^guild ticket add: /);
  assert.match(r.stderr, reason);
}

test("a valid Ticket with an uppercase file name is added queued, tagged with its Project, and listed by guild today", async () => {
  const { state, env } = setup();
  const file = writeTicket(state, "herald", "H-02-add-lead.md", VALID_HEADER);

  const add = await runGuild(["ticket", "add", file], { env });
  assert.equal(add.code, 0, add.stderr);
  assert.match(add.stdout, /H-02-add-lead/);

  const today = await runGuild(["today"], { env });
  assert.equal(today.code, 0, today.stderr);
  const section = (p: string) => today.stdout.split(/^(?=\S)/m).find((s) => s.startsWith(`${p}\n`)) ?? "";
  assert.match(section("herald"), /queued +ticket +H-02-add-lead +H-02: Short title/);
});

test("a Ticket outside the Home's state folder for its Project is refused", async () => {
  const { state, env } = setup();
  const elsewhere = join(tempDir("guild-elsewhere-"), "H-02.md");
  writeFileSync(elsewhere, `---\n${VALID_HEADER.join("\n")}\n---\n# H-02: Short title\n`);
  assertRefused(await runGuild(["ticket", "add", elsewhere], { env }), /tickets/);

  const nested = writeTicket(state, "herald/deeper", "H-03.md", VALID_HEADER);
  assertRefused(await runGuild(["ticket", "add", nested], { env }), /tickets/);

  const notMarkdown = writeTicket(state, "herald", "H-04.txt", VALID_HEADER);
  assertRefused(await runGuild(["ticket", "add", notMarkdown], { env }), /\.md/);
});

test("a Ticket whose project disagrees with its folder is refused, naming project", async () => {
  const { state, env } = setup();
  const file = writeTicket(state, "blog", "H-02.md", VALID_HEADER);
  assertRefused(await runGuild(["ticket", "add", file], { env }), /project: .*blog/);
  assert.match((await runGuild(["today"], { env })).stdout, /Nothing active in the Backlog/);
});

test("each missing or invalid header field is refused with exit 1 and one line naming the field", async () => {
  const cases: Array<[string, (lines: string[]) => string[], RegExp]> = [
    ["project missing", (l) => l.filter((x) => !x.startsWith("project:")), /missing field: project/],
    ["project not a name", (l) => l.map((x) => (x.startsWith("project:") ? "project: Her ald" : x)), /project: not a Project name/],
    ["role missing", (l) => l.filter((x) => !x.startsWith("role:")), /missing field: role/],
    ["role unknown", (l) => l.map((x) => (x.startsWith("role:") ? "role: reviewer" : x)), /role: must be builder/],
    ["playbook unknown", (l) => l.map((x) => (x.startsWith("playbook:") ? "playbook: nope" : x)), /playbook: no playbooks\/nope\.md/],
    ["playbook review reserved", (l) => l.map((x) => (x.startsWith("playbook:") ? "playbook: review" : x)), /playbook: review is reserved/],
    ["model empty", (l) => l.map((x) => (x.startsWith("model:") ? "model:" : x)), /model: must not be empty/],
    ["model missing", (l) => l.filter((x) => !x.startsWith("model:")), /missing field: model/],
    ["model shorthand unknown", (l) => l.map((x) => (x.startsWith("model:") ? "model: flash" : x)), /model: unknown model/],
    ["model retired unknown", (l) => l.map((x) => (x.startsWith("model:") ? "model: gemini-3.8-flash-low" : x)), /model: unknown model/],
    ["red-on-base invalid", (l) => l.map((x) => (x.startsWith("red-on-base:") ? "red-on-base: maybe" : x)), /red-on-base: must be yes or no/],
    ["seam-tests missing with red-on-base yes", (l) => l.slice(0, 6), /seam-tests: required when red-on-base is yes/],
    ["seam-tests not a list", (l) => l.map((x) => (x === "seam-tests:" ? "seam-tests: pytest" : x)).filter((x) => !x.startsWith("  -")), /seam-tests: must be a list/],
    ["seam-tests entry empty", (l) => [...l, "  - "], /seam-tests: an entry is empty/],
    ["door missing", (l) => l.filter((x) => !x.startsWith("door:")), /missing field: door/],
    ["door invalid", (l) => l.map((x) => (x.startsWith("door:") ? "door: sideways" : x)), /door: must be one-way or two-way/],
    ["visual invalid", (l) => [...l, "visual: maybe"], /visual: must be yes or no/],
    ["unknown key", (l) => [...l, "owner: someone"], /unknown field: owner/],
    ["no front matter", () => [], /missing front matter/],
  ];
  for (const [name, edit, reason] of cases) {
    const { state, env } = setup();
    const header = name === "no front matter" ? null : edit(VALID_HEADER);
    const file = writeTicket(state, "herald", "H-02.md", header);
    const r = await runGuild(["ticket", "add", file], { env: { ...env, GUILD_ADAPTER: "agy" } });
    assert.equal(r.code, 1, `${name}: ${r.stderr}`);
    assert.equal(r.stderr.trimEnd().split("\n").length, 1, `${name}: ${r.stderr}`);
    assert.match(r.stderr, reason, name);
  }
});

test("visual defaults to no and may be yes or no", async () => {
  for (const header of [VALID_HEADER, [...VALID_HEADER, "visual: yes"], [...VALID_HEADER, "visual: no"]]) {
    const { state, env } = setup();
    const r = await runGuild(["ticket", "add", writeTicket(state, "herald", "H-06.md", header)], { env });
    assert.equal(r.code, 0, r.stderr);
  }
});

test("a Ticket may name the home-builder Role (ticket 19: building the Home in a copy of Guildhall)", async () => {
  const { state, env } = setup();
  const header = VALID_HEADER.map((l) => (l.startsWith("role:") ? "role: home-builder" : l));
  const r = await runGuild(["ticket", "add", writeTicket(state, "herald", "H-07.md", header)], { env });
  assert.equal(r.code, 0, r.stderr);
});

test("a Ticket with no # heading after the front matter is refused, naming the title", async () => {
  const { state, env } = setup();
  const path = join(state, "tickets", "herald", "H-02.md");
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `---\n${VALID_HEADER.join("\n")}\n---\nno heading here\n`);
  assertRefused(await runGuild(["ticket", "add", path], { env }), /title: no/);
});

test("red-on-base no needs no Seam tests and is added", async () => {
  const { state, env } = setup();
  const header = VALID_HEADER.map((l) => (l === "red-on-base: yes" ? "red-on-base: no" : l)).slice(0, 6);
  const file = writeTicket(state, "herald", "H-05-no-red.md", header);
  const r = await runGuild(["ticket", "add", file], { env });
  assert.equal(r.code, 0, r.stderr);
});

test("adding the same Ticket file twice is refused, naming the existing Ticket", async () => {
  const { state, env } = setup();
  const file = writeTicket(state, "herald", "H-02-add-lead.md", VALID_HEADER);
  assert.equal((await runGuild(["ticket", "add", file], { env })).code, 0);

  const again = await runGuild(["ticket", "add", file], { env });
  assertRefused(again, /already added as Ticket H-02-add-lead/);
  const today = await runGuild(["today"], { env });
  assert.equal(today.stdout.match(/H-02-add-lead/g)?.length, 1, today.stdout);
});
