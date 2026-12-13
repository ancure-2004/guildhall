import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, runGuild, tempDir } from "../harness.ts";

/** A temporary Home state folder and Backlog file. */
function setup(): { state: string; env: Record<string, string> } {
  const state = tempDir("guild-state-");
  const backlog = join(tempDir("guild-backlog-"), "backlog.md");
  return { state, env: { GUILD_STATE: state, GUILD_BACKLOG: backlog } };
}

const WORKER_HEADER = [
  "project: herald",
  "role: builder",
  "playbook: bug-fix",
  "model: gemini-4-hydrogen-low",
  "door: two-way",
  "red-on-base: no",
];

function writeTicket(state: string, folder: string, name: string, header: string[], title = "Title"): string {
  const path = join(state, "tickets", folder, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `---\n${header.join("\n")}\n---\n# ${name.replace(/\.md$/, "")}: ${title}\n`);
  return path;
}

function assertRefused(r: { code: number | null; stdout: string; stderr: string }, reason: RegExp): void {
  assert.equal(r.code, 1, r.stderr);
  assert.equal(r.stdout, "");
  assert.equal(r.stderr.trimEnd().split("\n").length, 1, r.stderr);
  assert.match(r.stderr, /^guild ticket add: /);
  assert.match(r.stderr, reason);
}

test("a Worker Ticket is queued and add prints queued", async () => {
  const { state, env } = setup();
  const file = writeTicket(state, "herald", "H-01.md", WORKER_HEADER);
  const r = await runGuild(["ticket", "add", file], { env });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Added Ticket H-01 for herald \(queued\)/);
});

test("bad who value is refused naming who", async () => {
  const { state, env } = setup();
  const file = writeTicket(state, "herald", "H-01.md", [...WORKER_HEADER, "who: robot"]);
  assertRefused(await runGuild(["ticket", "add", file], { env }), /^guild ticket add: who: must be worker, chief/);
});

test("bad kind value is refused naming kind", async () => {
  const { state, env } = setup();
  const file = writeTicket(state, "herald", "H-01.md", [...WORKER_HEADER, "kind: invalid"]);
  assertRefused(await runGuild(["ticket", "add", file], { env }), /^guild ticket add: kind: must be build, tests, docs, refactor, parent/);
});

test("bad parent id is refused naming parent", async () => {
  const { state, env } = setup();
  const file = writeTicket(state, "herald", "H-01.md", [...WORKER_HEADER, "parent: invalid id!"]);
  assertRefused(await runGuild(["ticket", "add", file], { env }), /^guild ticket add: parent: not a Ticket id/);
});

test("children written on one line is refused naming children", async () => {
  const { state, env } = setup();
  const file = writeTicket(state, "herald", "P1.md", ["project: herald", "door: two-way", "kind: parent", "children: H-01"]);
  assertRefused(await runGuild(["ticket", "add", file], { env }), /^guild ticket add: children: must be a list/);
});

test("children with invalid id is refused naming children", async () => {
  const { state, env } = setup();
  const file = writeTicket(state, "herald", "P1.md", ["project: herald", "door: two-way", "kind: parent", "children:", "  - bad child!"]);
  assertRefused(await runGuild(["ticket", "add", file], { env }), /^guild ticket add: children: not a Ticket id/);
});

test("children given twice is refused naming children", async () => {
  const { state, env } = setup();
  const file = writeTicket(state, "herald", "P1.md", ["project: herald", "door: two-way", "kind: parent", "children:", "  - H-01", "children:", "  - H-02"]);
  assertRefused(await runGuild(["ticket", "add", file], { env }), /^guild ticket add: children: given twice/);
});

test("kind: parent needs children with at least one id", async () => {
  const { state, env } = setup();
  const file = writeTicket(state, "herald", "P1.md", ["project: herald", "door: two-way", "kind: parent"]);
  assertRefused(await runGuild(["ticket", "add", file], { env }), /^guild ticket add: children: required on a Parent Ticket/);
});

test("kind: parent refuses parent:", async () => {
  const { state, env } = setup();
  const file = writeTicket(state, "herald", "P1.md", ["project: herald", "door: two-way", "kind: parent", "parent: P0", "blocked-by: none", "children:", "  - H-01"]);
  assertRefused(await runGuild(["ticket", "add", file], { env }), /^guild ticket add: parent: not allowed on a Parent Ticket/);
});

test("kind: parent refuses seam-tests:", async () => {
  const { state, env } = setup();
  const file = writeTicket(state, "herald", "P1.md", [
    "project: herald",
    "door: two-way",
    "kind: parent",
    "children:",
    "  - H-01",
    "seam-tests:",
    "  - pytest",
  ]);
  assertRefused(await runGuild(["ticket", "add", file], { env }), /^guild ticket add: seam-tests: not allowed on a Parent Ticket/);
});

test("kind: parent refuses touches:", async () => {
  const { state, env } = setup();
  const file = writeTicket(state, "herald", "P1.md", [
    "project: herald",
    "door: two-way",
    "kind: parent",
    "children:",
    "  - H-01",
    "touches:",
    "  - a.ts",
  ]);
  assertRefused(await runGuild(["ticket", "add", file], { env }), /^guild ticket add: touches: not allowed on a Parent Ticket/);
});

test("any other kind refuses children:", async () => {
  const { state, env } = setup();
  const file = writeTicket(state, "herald", "H-01.md", [...WORKER_HEADER, "kind: build", "children:", "  - H-02"]);
  assertRefused(await runGuild(["ticket", "add", file], { env }), /^guild ticket add: children: not allowed on a build Ticket/);
});

test("Parent Ticket and Chief Ticket may leave out role, playbook, model and red-on-base", async () => {
  const { state, env } = setup();
  const parentFile = writeTicket(state, "herald", "P1.md", ["project: herald", "door: two-way", "kind: parent", "children:", "  - H-01"]);
  const rParent = await runGuild(["ticket", "add", parentFile], { env });
  assert.equal(rParent.code, 0, rParent.stderr);

  const chiefFile = writeTicket(state, "herald", "C1.md", ["project: herald", "door: two-way", "who: chief"]);
  const rChief = await runGuild(["ticket", "add", chiefFile], { env });
  assert.equal(rChief.code, 0, rChief.stderr);
});

test("Worker Ticket still needs role, playbook, model and red-on-base", async () => {
  for (const field of ["role", "playbook", "model", "red-on-base"]) {
    const { state, env } = setup();
    const header = WORKER_HEADER.filter((l) => !l.startsWith(`${field}:`));
    const file = writeTicket(state, "herald", "H-01.md", header);
    assertRefused(await runGuild(["ticket", "add", file], { env: { ...env, GUILD_ADAPTER: "agy" } }), new RegExp(`^guild ticket add: missing field: ${field}`));
  }
});

test("parent: <id> must name a Parent Ticket already added in the Backlog", async () => {
  const { state, env } = setup();
  const file = writeTicket(state, "herald", "H-01.md", [...WORKER_HEADER, "parent: P99", "blocked-by: none"]);
  assertRefused(await runGuild(["ticket", "add", file], { env }), /^guild ticket add: parent: P99 is not a Ticket in the Backlog/);

  const notParent = writeTicket(state, "herald", "H-02.md", WORKER_HEADER);
  assert.equal((await runGuild(["ticket", "add", notParent], { env })).code, 0);

  const childBad = writeTicket(state, "herald", "H-03.md", [...WORKER_HEADER, "parent: H-02", "blocked-by: none"]);
  assertRefused(await runGuild(["ticket", "add", childBad], { env }), /^guild ticket add: parent: H-02 is not a Parent Ticket/);

  const parentFile = writeTicket(state, "herald", "P1.md", ["project: herald", "door: two-way", "kind: parent", "children:", "  - H-04"]);
  assert.equal((await runGuild(["ticket", "add", parentFile], { env })).code, 0);

  const childGood = writeTicket(state, "herald", "H-04.md", [...WORKER_HEADER, "parent: P1", "blocked-by: none"]);
  const rChild = await runGuild(["ticket", "add", childGood], { env });
  assert.equal(rChild.code, 0, rChild.stderr);
});

test("guild ticket add adds kind: parent held with reason 'Parent Ticket: <n> children' and prints held", async () => {
  const { state, env } = setup();
  const parentFile = writeTicket(state, "herald", "P1.md", [
    "project: herald",
    "door: two-way",
    "kind: parent",
    "children:",
    "  - H-01",
    "  - H-02",
  ]);
  const r = await runGuild(["ticket", "add", parentFile], { env });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Added Ticket P1 for herald \(held\)/);
});

test("guild ticket add adds who: chief held with reason 'the Chief's work' and prints held", async () => {
  const { state, env } = setup();
  const chiefFile = writeTicket(state, "herald", "C1.md", ["project: herald", "door: two-way", "who: chief"]);
  const r = await runGuild(["ticket", "add", chiefFile], { env });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Added Ticket C1 for herald \(held\)/);
});

test("guild today shows both held, with their reason, under their Project", async () => {
  const { state, env } = setup();
  const parentFile = writeTicket(state, "herald", "P1.md", [
    "project: herald",
    "door: two-way",
    "kind: parent",
    "children:",
    "  - H-01",
    "  - H-02",
  ]);
  assert.equal((await runGuild(["ticket", "add", parentFile], { env })).code, 0);

  const chiefFile = writeTicket(state, "herald", "C1.md", ["project: herald", "door: two-way", "who: chief"]);
  assert.equal((await runGuild(["ticket", "add", chiefFile], { env })).code, 0);

  const today = await runGuild(["today"], { env });
  assert.equal(today.code, 0, today.stderr);
  const section = today.stdout.split(/^(?=\S)/m).find((s) => s.startsWith("herald\n")) ?? "";

  assert.match(section, /held +ticket +P1 +P1: Title/);
  assert.match(section, /Parent Ticket: 2 children/);
  assert.match(section, /held +ticket +C1 +C1: Title/);
  assert.match(section, /the Chief's work/);
});
