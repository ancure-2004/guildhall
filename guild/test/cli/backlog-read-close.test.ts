import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, readlinkSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runGuild, test, tempDir } from "../harness.ts";
import { queue, setup, type Run } from "../runner-setup.ts";

/** A Ticket's copy of the fixture Project for a Ticket: a full clone on branch guild/<ticket>, as the Runner leaves it. */
function keepCopy(t: Run, id: string): string {
  const copy = join(t.projects, `herald--${id}`);
  t.fixture.git("clone", "-q", t.fixture.dir, copy);
  t.fixture.git("-C", copy, "checkout", "-q", "-b", `guild/${id}`);
  return copy;
}

async function addRequest(t: Run, text: string, project = "herald"): Promise<string> {
  const r = await runGuild(["request", "add", text, "--project", project], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
  return r.stdout.match(/Request (rq-\S+) for/)![1];
}

test("request show prints the full text byte for byte, with Project, state and notes", async () => {
  const t = setup();
  const said = `${"long words ".repeat(20)}\n\n  second "line" & #more  `;
  const id = await addRequest(t, said);
  const open = await runGuild(["request", "show", id], { env: t.env });
  assert.equal(open.code, 0, open.stderr);
  assert.ok(open.stdout.includes(said), open.stdout);
  assert.match(open.stdout, /Project: herald/);
  assert.match(open.stdout, /State: queued/);
  await runGuild(["request", "done", id, "--note", "handled it"], { env: t.env });
  const done = await runGuild(["request", "show", id], { env: t.env });
  assert.match(done.stdout, /State: done/);
  assert.ok(done.stdout.includes(said));
  assert.match(done.stdout, /handled it/);
});

test("request show refuses an unknown id and a Ticket id in one line", async () => {
  const t = setup();
  await queue(t, "H-02");
  const unknown = await runGuild(["request", "show", "rq-nope"], { env: t.env });
  assert.equal(unknown.code, 1);
  assert.match(unknown.stderr, /no Request rq-nope/);
  const ticket = await runGuild(["request", "show", "H-02"], { env: t.env });
  assert.equal(ticket.code, 1);
  assert.match(ticket.stderr, /H-02 is a ticket, not a Request/);
  assert.equal(ticket.stderr.trim().split("\n").length, 1);
});

test("ticket close marks a queued Ticket done with its note and it leaves guild today", async () => {
  const t = setup();
  await queue(t, "H-02");
  const r = await runGuild(["ticket", "close", "H-02", "--note", "dropped on purpose"], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Ticket H-02 is closed/);
  const today = await runGuild(["today"], { env: t.env });
  assert.doesNotMatch(today.stdout, /H-02/);
  const note = await runGuild(["ticket", "close", "H-02", "--note", "again"], { env: t.env });
  assert.equal(note.code, 1);
});

test("ticket close needs a note", async () => {
  const t = setup();
  await queue(t, "H-02");
  const r = await runGuild(["ticket", "close", "H-02"], { env: t.env });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--note/);
});

test("ticket close deletes the Ticket's copy and its branch, never the Master's copy", async () => {
  const t = setup();
  await queue(t, "H-02");
  await queue(t, "H-03");
  const copy = keepCopy(t, "H-02");
  const other = keepCopy(t, "H-03");
  const before = t.fixture.git("rev-parse", "HEAD");
  const r = await runGuild(["ticket", "close", "H-02", "--note", "gone"], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(existsSync(copy), false);
  assert.equal(existsSync(other), true);
  assert.equal(existsSync(join(t.fixture.dir, ".git")), true);
  assert.equal(t.fixture.git("rev-parse", "HEAD"), before);
  assert.equal(t.fixture.git("branch", "--list", "guild/*"), "");
  assert.match(t.fixture.git("-C", other, "branch", "--list", "guild/H-03"), /guild\/H-03/);
  assert.equal(existsSync(join(copy, ".git")), false);
});

test("ticket close unlinks a symlinked copy and never follows it", async () => {
  const t = setup();
  await queue(t, "H-02");
  const target = tempDir("guild-keep-");
  writeFileSync(join(target, "precious.txt"), "keep me");
  const link = join(t.projects, "herald--H-02");
  symlinkSync(target, link);
  const r = await runGuild(["ticket", "close", "H-02", "--note", "gone"], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(lstatSync(link, { throwIfNoEntry: false }), undefined);
  assert.equal(existsSync(join(target, "precious.txt")), true);
  assert.equal(readlinkSync(join(t.projects, "herald")).length > 0, true);
});

test("ticket close refuses a Ticket the Runner is working, naming it, and keeps its copy", async () => {
  const t = setup();
  await queue(t, "H-02");
  const copy = keepCopy(t, "H-02");
  writeFileSync(join(t.state, "runner.json"), JSON.stringify({ pid: process.pid, startedAt: "2026-11-25T00:00:00.000Z", inFlight: ["H-02"], waiting: [] }));
  const r = await runGuild(["ticket", "close", "H-02", "--note", "n"], { env: t.env });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /H-02 is being worked by the Runner/);
  assert.equal(existsSync(copy), true);
  assert.match((await runGuild(["today"], { env: t.env })).stdout, /H-02/);
});

test("ticket close refuses a Request and points at request done", async () => {
  const t = setup();
  const id = await addRequest(t, "some ask");
  const r = await runGuild(["ticket", "close", id, "--note", "n"], { env: t.env });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /is a request, not a Ticket.*request done/);
  const unknown = await runGuild(["ticket", "close", "H-99", "--note", "n"], { env: t.env });
  assert.equal(unknown.code, 1);
  assert.match(unknown.stderr, /no Ticket H-99/);
});

test("ticket close refuses a Ticket whose Project name contains --", async () => {
  const t = setup();
  const file = join(t.state, "tickets", "odd--proj", "H-07.md");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, ["---", "project: odd--proj", "role: builder", "playbook: feature", "model: gemini-4-hydrogen-low", "door: two-way", "red-on-base: no", "---", "# H-07: x", ""].join("\n"));
  const add = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(add.code, 0, add.stderr);
  const r = await runGuild(["ticket", "close", "H-07", "--note", "n"], { env: t.env });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--/);
});

test("guild --help lists request show and ticket close", async () => {
  const r = await runGuild(["--help"]);
  assert.match(r.stdout, /request add .*request show <id>/);
  assert.match(r.stdout, /ticket add <file> \|.*ticket close <id> --note <why>/);
});
