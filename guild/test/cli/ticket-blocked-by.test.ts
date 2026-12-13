import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, runGuild } from "../harness.ts";
import { setup } from "../runner-setup.ts";

const WORKER_HEADER = [
  "project: herald",
  "role: builder",
  "playbook: bug-fix",
  "model: gemini-4-hydrogen-low",
  "door: two-way",
  "red-on-base: no",
];

function writeTicket(state: string, project: string, name: string, header: string[], body = ""): string {
  const path = join(state, "tickets", project, name);
  mkdirSync(dirname(path), { recursive: true });
  const content = `---\n${header.join("\n")}\n---\n# ${name.replace(/\.md$/, "")}: Title\n\n${body}`;
  writeFileSync(path, content);
  return path;
}

test("accepts valid child ticket with blocked-by pointing to same-project ticket and warns on missing pattern file", async () => {
  const t = setup();
  const base = writeTicket(t.state, "herald", "H-01.md", [...WORKER_HEADER, "touches:", "  - src/a.ts"]);
  const rBase = await runGuild(["ticket", "add", base], { env: t.env });
  assert.equal(rBase.code, 0, rBase.stderr);

  const child = writeTicket(
    t.state,
    "herald",
    "H-02.md",
    [...WORKER_HEADER, "blocked-by:", "  - H-01", "touches:", "  - src/b.ts"],
    "## Follow the pattern in\n`src/from-h01.ts` for how it works.\n",
  );
  const r = await runGuild(["ticket", "add", child], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Added Ticket H-02 for herald \(queued\)/);
  assert.match(r.stderr, /src\/from-h01\.ts/);
});

test("accepts child ticket with blocked-by pointing to landed ticket, but refuses missing pattern file when all blockers landed", async () => {
  const t = setup();
  const outcomesPath = join(t.state, "outcomes.jsonl");
  mkdirSync(dirname(outcomesPath), { recursive: true });
  writeFileSync(
    outcomesPath,
    JSON.stringify({ ticket: "H-00", project: "herald", state: "landed", at: "2026-01-01T00:00:00Z" }) + "\n",
  );

  const okChild = writeTicket(t.state, "herald", "H-01.md", [
    ...WORKER_HEADER,
    "blocked-by: H-00",
    "touches:",
    "  - src/a.ts",
  ]);
  const rOk = await runGuild(["ticket", "add", okChild], { env: t.env });
  assert.equal(rOk.code, 0, rOk.stderr);

  const badChild = writeTicket(
    t.state,
    "herald",
    "H-02.md",
    [...WORKER_HEADER, "blocked-by:", "  - H-00", "touches:", "  - src/b.ts"],
    "## Follow the pattern in\n`src/missing.ts` for how it works.\n",
  );
  const rBad = await runGuild(["ticket", "add", badChild], { env: t.env });
  assert.equal(rBad.code, 1, rBad.stderr);
  assert.match(rBad.stderr, /src\/missing\.ts/);
});

test("refuses blocked-by on parent ticket", async () => {
  const t = setup();
  const base = writeTicket(t.state, "herald", "H-01.md", [...WORKER_HEADER, "touches:", "  - src/a.ts"]);
  await runGuild(["ticket", "add", base], { env: t.env });

  const parent = writeTicket(t.state, "herald", "P-01.md", [
    "project: herald",
    "kind: parent",
    "door: two-way",
    "blocked-by:",
    "  - H-01",
    "children:",
    "  - H-01",
  ]);
  const r = await runGuild(["ticket", "add", parent], { env: t.env });
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, /blocked-by/);
});

test("refuses self-blocking", async () => {
  const t = setup();
  const self = writeTicket(t.state, "herald", "H-01.md", [
    ...WORKER_HEADER,
    "blocked-by:",
    "  - H-01",
    "touches:",
    "  - src/a.ts",
  ]);
  const r = await runGuild(["ticket", "add", self], { env: t.env });
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, /H-01/);
});

test("refuses unknown blocker ID", async () => {
  const t = setup();
  const child = writeTicket(t.state, "herald", "H-01.md", [
    ...WORKER_HEADER,
    "blocked-by:",
    "  - H-999",
    "touches:",
    "  - src/a.ts",
  ]);
  const r = await runGuild(["ticket", "add", child], { env: t.env });
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, /H-999/);
});

test("refuses cross-project blocker ID", async () => {
  const t = setup();
  const other = writeTicket(t.state, "other", "O-01.md", [
    "project: other",
    "role: builder",
    "playbook: bug-fix",
    "model: gemini-4-hydrogen-low",
    "door: two-way",
    "red-on-base: no",
    "touches:",
    "  - src/a.ts",
  ]);
  const rOther = await runGuild(["ticket", "add", other], { env: t.env });
  assert.equal(rOther.code, 0, rOther.stderr);

  const child = writeTicket(t.state, "herald", "H-01.md", [
    ...WORKER_HEADER,
    "blocked-by:",
    "  - O-01",
    "touches:",
    "  - src/b.ts",
  ]);
  const r = await runGuild(["ticket", "add", child], { env: t.env });
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, /O-01/);
});

test("refuses 2-node dependency cycle", async () => {
  const t = setup();
  const a = writeTicket(t.state, "herald", "H-01.md", [...WORKER_HEADER, "touches:", "  - src/a.ts"]);
  await runGuild(["ticket", "add", a], { env: t.env });

  writeTicket(t.state, "herald", "H-01.md", [
    ...WORKER_HEADER,
    "blocked-by:",
    "  - H-02",
    "touches:",
    "  - src/a.ts",
  ]);

  const b = writeTicket(t.state, "herald", "H-02.md", [
    ...WORKER_HEADER,
    "blocked-by:",
    "  - H-01",
    "touches:",
    "  - src/b.ts",
  ]);
  const rCycle = await runGuild(["ticket", "add", b], { env: t.env });
  assert.equal(rCycle.code, 1, rCycle.stderr);
  assert.match(rCycle.stderr, /cycle|circular/i);
});

test("refuses combining blocked-by with continues", async () => {
  const t = setup();
  const a = writeTicket(t.state, "herald", "H-01.md", [...WORKER_HEADER, "touches:", "  - src/a.ts"]);
  await runGuild(["ticket", "add", a], { env: t.env });

  const child = writeTicket(t.state, "herald", "H-02.md", [
    ...WORKER_HEADER,
    "blocked-by:",
    "  - H-01",
    "continues: H-01",
    "touches:",
    "  - src/b.ts",
  ]);
  const r = await runGuild(["ticket", "add", child], { env: t.env });
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, /continues/);
});

test("refuses missing pattern file when blocked-by is absent", async () => {
  const t = setup();
  const child = writeTicket(
    t.state,
    "herald",
    "H-01.md",
    [...WORKER_HEADER, "touches:", "  - src/a.ts"],
    "## Follow the pattern in\n`src/missing.ts` for how it works.\n",
  );
  const r = await runGuild(["ticket", "add", child], { env: t.env });
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, /src\/missing\.ts/);
});

test("accepts inline bracket blocked-by: [H-01, H-02]", async () => {
  const t = setup();
  const a = writeTicket(t.state, "herald", "H-01.md", [...WORKER_HEADER, "touches:", "  - src/a.ts"]);
  const b = writeTicket(t.state, "herald", "H-02.md", [...WORKER_HEADER, "touches:", "  - src/b.ts"]);
  assert.equal((await runGuild(["ticket", "add", a], { env: t.env })).code, 0);
  assert.equal((await runGuild(["ticket", "add", b], { env: t.env })).code, 0);

  const c = writeTicket(t.state, "herald", "H-03.md", [
    ...WORKER_HEADER,
    "blocked-by: [H-01, H-02]",
    "touches:",
    "  - src/c.ts",
  ]);
  const r = await runGuild(["ticket", "add", c], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
});

test("child Ticket requires explicit blocked-by (accepts blocked-by: none, refuses missing)", async () => {
  const t = setup();
  const parent = writeTicket(t.state, "herald", "P-01.md", [
    "project: herald",
    "kind: parent",
    "door: two-way",
    "children:",
    "  - H-01",
    "  - H-02",
  ]);
  assert.equal((await runGuild(["ticket", "add", parent], { env: t.env })).code, 0);
  const missing = writeTicket(t.state, "herald", "H-01.md", [
    ...WORKER_HEADER,
    "parent: P-01",
    "touches:",
    "  - src/a.ts",
  ]);
  const r1 = await runGuild(["ticket", "add", missing], { env: t.env });
  assert.equal(r1.code, 1);
  assert.match(r1.stderr, /blocked-by: required on a child Ticket/);

  const unblocked = writeTicket(t.state, "herald", "H-02.md", [
    ...WORKER_HEADER,
    "parent: P-01",
    "blocked-by: none",
    "touches:",
    "  - src/b.ts",
  ]);
  const r2 = await runGuild(["ticket", "add", unblocked], { env: t.env });
  assert.equal(r2.code, 0, r2.stderr);
});

test("refuses invalid Ticket id in blocked-by", async () => {
  const t = setup();
  const bad = writeTicket(t.state, "herald", "H-01.md", [
    ...WORKER_HEADER,
    "blocked-by: [not valid!]",
    "touches:",
    "  - src/a.ts",
  ]);
  const r = await runGuild(["ticket", "add", bad], { env: t.env });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /blocked-by: not a Ticket id/);
});
