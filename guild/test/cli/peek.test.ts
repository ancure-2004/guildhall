import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BACKLOG_TOOL_BIN, runSync, startGuild, startProcess, tempDir, test, until, type RunningGuild } from "../harness.ts";

/** A temp Home for `guild peek`: its state folder and Backlog, with the Tickets given added as Ticket entries. */
function home(...tickets: string[]): { state: string; env: Record<string, string> } {
  const root = tempDir("guild-peek-");
  const state = join(root, "state");
  const backlog = join(root, "backlog.md");
  for (const id of tickets) {
    const r = runSync(BACKLOG_TOOL_BIN, ["add", id, `${id}: a Ticket`, "--kind", "ticket", "--repo", "herald", "--body", "x", "--file", backlog], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr + r.stdout);
  }
  return { state, env: { GUILD_STATE: state, GUILD_BACKLOG: backlog } };
}

/** Append text to one Attempt's worker.log, as the Runner's Worker does while it runs. */
function log(state: string, ticket: string, attempt: number, text: string): void {
  const dir = join(state, "runs", ticket, `attempt-${attempt}`);
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, "worker.log"), text);
}

/** Write the Runner's live file: a live process (its command line names guild) with these Tickets in flight. */
function runner(state: string, inFlight: string[]): { set: (inFlight: string[]) => void; kill: () => void } {
  mkdirSync(state, { recursive: true });
  const proc = startProcess("sh", ["-c", "sleep 60", "guild"], { stdio: "ignore" });
  const pid = proc.pid ?? 0;
  const set = (list: string[]) => writeFileSync(join(state, "runner.json"), JSON.stringify({ pid, startedAt: new Date().toISOString(), inFlight: list, waiting: [] }));
  set(inFlight);
  return { set, kill: () => proc.kill() };
}

/** Start `guild peek` and keep what it prints so far in `out.text`. */
function peek(args: string[], env: Record<string, string>): RunningGuild & { out: { text: string } } {
  const guild = startGuild(["peek", ...args], { env });
  const out = { text: "" };
  guild.child.stdout?.on("data", (d) => (out.text += d));
  return Object.assign(guild, { out });
}

/** Every file under a folder, relative and sorted (none when the folder does not exist). */
function filesUnder(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String).sort() : [];
}

/** The lines of a Worker's log in peek's output (its header lines are left out). */
function logLines(stdout: string): string[] {
  return stdout.split("\n").filter((l) => /^(first|second|third|fourth|one|two|long line here|reset)\b/.test(l));
}

test("a running Ticket's log is printed, then followed: each new line appears once", async () => {
  const { state, env } = home("H-01");
  log(state, "H-01", 1, "first\n");
  const r = runner(state, ["H-01"]);
  const p = peek(["H-01"], env);
  try {
    assert.ok(await until(() => p.out.text.includes("first"), 20_000), "the first line is printed");
    log(state, "H-01", 1, "second\nthi");
    assert.ok(await until(() => p.out.text.includes("second"), 20_000), "the second line is followed");
    log(state, "H-01", 1, "rd\nfo");
    log(state, "H-01", 1, "urth\n");
    assert.ok(await until(() => p.out.text.includes("fourth"), 20_000), "a line split over two writes is followed");
    r.set([]);
    const done = await p.result;
    assert.equal(done.code, 0, done.stderr);
    assert.deepEqual(logLines(done.stdout), ["first", "second", "third", "fourth"]);
  } finally {
    r.kill();
    p.child.kill();
  }
});

test("a new Attempt's log is followed, under a line naming the Attempt", async () => {
  const { state, env } = home("H-02");
  log(state, "H-02", 1, "one\n");
  const r = runner(state, ["H-02"]);
  const p = peek(["H-02"], env);
  try {
    assert.ok(await until(() => p.out.text.includes("one"), 20_000), "attempt 1's line is printed");
    log(state, "H-02", 2, "two\n");
    r.set(["H-02"]);
    assert.ok(await until(() => p.out.text.includes("two"), 20_000), "attempt 2's line is followed");
    assert.match(p.out.text, /attempt 2/);
    r.set([]);
    const done = await p.result;
    assert.equal(done.code, 0, done.stderr);
    assert.deepEqual(logLines(done.stdout), ["one", "two"]);
  } finally {
    r.kill();
    p.child.kill();
  }
});

test("a log that gets shorter is read again from its start, with a note line", async () => {
  const { state, env } = home("H-07");
  log(state, "H-07", 1, "one\nlong line here\n");
  const r = runner(state, ["H-07"]);
  const p = peek(["H-07"], env);
  try {
    assert.ok(await until(() => p.out.text.includes("long line here"), 20_000), "the first lines are printed");
    writeFileSync(join(state, "runs", "H-07", "attempt-1", "worker.log"), "reset\n");
    assert.ok(await until(() => p.out.text.includes("reset"), 20_000), "the replaced log is read from its start");
    assert.match(p.out.text, /attempt 1's log got shorter/);
    r.set([]);
    const done = await p.result;
    assert.equal(done.code, 0, done.stderr);
    assert.deepEqual(logLines(done.stdout), ["one", "long line here", "reset"]);
  } finally {
    r.kill();
    p.child.kill();
  }
});

test("a Ticket that leaves running ends peek with 0, after its last lines are printed", async () => {
  const { state, env } = home("H-03");
  log(state, "H-03", 1, "first\n");
  const r = runner(state, ["H-03"]);
  const p = peek(["H-03"], env);
  try {
    assert.ok(await until(() => p.out.text.includes("first"), 20_000), "the first line is printed");
    log(state, "H-03", 1, "third\n");
    r.set([]);
    const done = await p.result;
    assert.equal(done.code, 0, done.stderr);
    assert.deepEqual(logLines(done.stdout), ["first", "third"]);
  } finally {
    r.kill();
    p.child.kill();
  }
});

test("a Ticket not running prints its last Attempt's log and exits 0", async () => {
  const { state, env } = home("H-04");
  log(state, "H-04", 1, "one\n");
  log(state, "H-04", 2, "two\n");
  const before = filesUnder(state);
  const done = await startGuild(["peek", "H-04"], { env }).result;
  assert.equal(done.code, 0, done.stderr);
  assert.deepEqual(logLines(done.stdout), ["two"]);
  assert.match(done.stdout, /attempt 2/);
  assert.deepEqual(filesUnder(state), before, "peek wrote nothing under the Home");
});

test("a Ticket with no Attempt yet is said so, and peek exits 0", async () => {
  const { env } = home("H-05");
  const done = await startGuild(["peek", "H-05"], { env }).result;
  assert.equal(done.code, 0, done.stderr);
  assert.match(done.stdout, /H-05 has no Attempt yet/);
});

test("an unknown Ticket is refused in one line, and peek writes nothing", async () => {
  const { state, env } = home("H-06");
  const done = await startGuild(["peek", "NOPE"], { env }).result;
  assert.equal(done.code, 1);
  assert.equal(done.stdout, "");
  assert.match(done.stderr, /^guild: no Ticket NOPE in the Backlog/);
  assert.equal(done.stderr.trim().split("\n").length, 1);
  assert.deepEqual(filesUnder(state), []);
});

test("peek with no Ticket names the usage and exits 1", async () => {
  const { env } = home();
  const done = await startGuild(["peek"], { env }).result;
  assert.equal(done.code, 1);
  assert.match(done.stderr, /usage: guild peek <ticket>/);
});
