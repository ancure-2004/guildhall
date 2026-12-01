import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BACKLOG_TOOL_BIN, runGuild, runSync, startGuild, startProcess, tempDir, test, until } from "../harness.ts";

/** A temp Home for `guild peek` with one Ticket whose Ticket file says `where` (its entry's body names that file). */
function home(id: string, where: "local" | "cloud"): { state: string; env: Record<string, string> } {
  const root = tempDir("guild-peek-cloud-");
  const state = join(root, "state");
  const items = join(root, "backlog.md");
  const file = join(root, `${id}.md`);
  writeFileSync(file, `---\nproject: herald\nrole: builder\nplaybook: feature\nmodel: gemini-4-hydrogen-low\nkind: build\ndoor: two-way\nred-on-base: no\nwhere: ${where}\n---\n# ${id}: a Ticket\n`);
  const r = runSync(BACKLOG_TOOL_BIN, ["add", id, `${id}: a Ticket`, "--kind", "ticket", "--repo", "herald", "--body", file, "--file", items], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return { state, env: { GUILD_STATE: state, GUILD_BACKLOG: items } };
}

/** Write a file into one Attempt's folder. */
function put(state: string, ticket: string, attempt: number, name: string, text: string): void {
  const dir = join(state, "runs", ticket, `attempt-${attempt}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), text);
}

test("a cloud Ticket that is not running prints its last screen once, under a time line", async () => {
  const { state, env } = home("C-01", "cloud");
  put(state, "C-01", 1, "screen.txt", "old screen\n");
  put(state, "C-01", 2, "screen.txt", "the cloud screen\n");
  put(state, "C-01", 2, "worker.log", "an empty-looking log\n");
  const r = await runGuild(["peek", "C-01"], { env });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^── screen at \d\d:\d\d ──$/m);
  assert.match(r.stdout, /the cloud screen/);
  assert.doesNotMatch(r.stdout, /old screen|empty-looking/);
});

test("a cloud Ticket with no screen.txt prints one line and exits 0", async () => {
  const { state, env } = home("C-02", "cloud");
  put(state, "C-02", 1, "worker.log", "log text\n");
  const r = await runGuild(["peek", "C-02"], { env });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.trim(), "C-02 has no screen yet");
});

test("a local Ticket still prints its worker.log", async () => {
  const { state, env } = home("L-01", "local");
  put(state, "L-01", 1, "worker.log", "local log line\n");
  put(state, "L-01", 1, "screen.txt", "not for local\n");
  const r = await runGuild(["peek", "L-01"], { env });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /local log line/);
  assert.doesNotMatch(r.stdout, /not for local/);
});

test("a running cloud Ticket prints each new version of its screen once and stops when it ends", async () => {
  const { state, env } = home("C-03", "cloud");
  put(state, "C-03", 1, "screen.txt", "screen one\n");
  const proc = startProcess("sh", ["-c", "sleep 60", "guild"], { stdio: "ignore" });
  const set = (list: string[]) => writeFileSync(join(state, "runner.json"), JSON.stringify({ pid: proc.pid ?? 0, startedAt: new Date().toISOString(), inFlight: list, waiting: [] }));
  set(["C-03"]);
  const p = startGuild(["peek", "C-03"], { env });
  let text = "";
  p.child.stdout?.on("data", (d) => (text += d));
  try {
    assert.ok(await until(() => text.includes("screen one"), 20_000), "the first screen is printed");
    put(state, "C-03", 1, "screen.txt", "screen two\n");
    assert.ok(await until(() => text.includes("screen two"), 20_000), "the changed screen is printed");
    set([]);
    const done = await p.result;
    assert.equal(done.code, 0, done.stderr);
    assert.equal(done.stdout.split("screen one").length, 2);
    assert.equal(done.stdout.split("screen two").length, 2);
    assert.equal(done.stdout.match(/── screen at/g)?.length, 2);
  } finally {
    proc.kill();
    p.child.kill();
  }
});
