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

test("today shows children under their active Parent Ticket indented, and orphan child unindented", async () => {
  const { state, env } = setup();

  const p0File = writeTicket(state, "herald", "P0.md", [
    "project: herald",
    "door: two-way",
    "kind: parent",
    "children:",
    "  - H-00",
  ]);
  assert.equal((await runGuild(["ticket", "add", p0File], { env })).code, 0);

  const h00File = writeTicket(state, "herald", "H-00.md", [...WORKER_HEADER, "parent: P0", "blocked-by: none"], "Child of done parent");
  assert.equal((await runGuild(["ticket", "add", h00File], { env })).code, 0);

  const closeP0 = await runGuild(["ticket", "close", "P0", "--note", "finished"], { env });
  assert.equal(closeP0.code, 0, closeP0.stderr);

  const p1File = writeTicket(state, "herald", "P1.md", [
    "project: herald",
    "door: two-way",
    "kind: parent",
    "children:",
    "  - H-02",
    "  - H-01",
  ]);
  assert.equal((await runGuild(["ticket", "add", p1File], { env })).code, 0);

  const h01File = writeTicket(state, "herald", "H-01.md", [...WORKER_HEADER, "parent: P1", "blocked-by: none"], "Child 1");
  assert.equal((await runGuild(["ticket", "add", h01File], { env })).code, 0);

  const h02File = writeTicket(state, "herald", "H-02.md", [...WORKER_HEADER, "parent: P1", "blocked-by: none"], "Child 2");
  assert.equal((await runGuild(["ticket", "add", h02File], { env })).code, 0);

  const h04File = writeTicket(state, "herald", "H-04.md", [...WORKER_HEADER, "parent: P1", "blocked-by: none"], "Child 4 not in list");
  assert.equal((await runGuild(["ticket", "add", h04File], { env })).code, 0);

  const h03File = writeTicket(state, "herald", "H-03.md", WORKER_HEADER, "Standalone ticket");
  assert.equal((await runGuild(["ticket", "add", h03File], { env })).code, 0);

  const addReq = await runGuild(["request", "add", "A feature ask", "--project", "herald"], { env });
  assert.equal(addReq.code, 0, addReq.stderr);

  const today = await runGuild(["today"], { env });
  assert.equal(today.code, 0, today.stderr);

  const section = today.stdout.split(/^(?=\S)/m).find((s) => s.startsWith("herald\n")) ?? "";
  const lines = section.split("\n").filter((l) => l.trim() !== "");

  assert.equal(lines[0], "herald");

  const h00Line = lines.find((l) => l.includes("H-00"));
  assert.ok(h00Line, "H-00 should be present");
  assert.match(h00Line, /^ {2}queued +ticket +H-00 \(parent P0\) {2}H-00: Child of done parent$/);

  const h03Line = lines.find((l) => l.includes("H-03"));
  assert.ok(h03Line, "H-03 should be present");
  assert.match(h03Line, /^ {2}queued +ticket +H-03 {2}H-03: Standalone ticket$/);

  const reqLine = lines.find((l) => l.includes("A feature ask"));
  assert.ok(reqLine, "request should be present");
  assert.match(reqLine, /^ {2}queued +request +rq\S+ {2}A feature ask$/);

  const p1Index = lines.findIndex((l) => l.includes("P1"));
  assert.ok(p1Index !== -1, "P1 should be present");
  assert.match(lines[p1Index], /^ {2}held +ticket +P1 {2}P1: Title$/);
  assert.match(lines[p1Index + 1], /^ {6}Parent Ticket: 2 children$/);

  assert.match(lines[p1Index + 2], /^ {4}queued +ticket +H-02 {2}H-02: Child 2$/);
  assert.match(lines[p1Index + 3], /^ {4}queued +ticket +H-01 {2}H-01: Child 1$/);
  assert.match(lines[p1Index + 4], /^ {4}queued +ticket +H-04 {2}H-04: Child 4 not in list$/);
});
