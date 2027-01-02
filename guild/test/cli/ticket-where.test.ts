/**
 * Where a Ticket runs and how many Cloud Workers at once (Day 6 ticket C4.1; ADR 0010): the `where:` header field
 * through `guild ticket add`, and the `cloud` settings through `guild config`.
 */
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

const WORKER_HEADER = ["project: herald", "role: builder", "playbook: bug-fix", "model: gemini-4-hydrogen-low", "door: two-way", "red-on-base: no"];

/** A Ticket file in the state folder's tickets/herald/ with the header lines given. */
function writeTicket(state: string, name: string, header: string[]): string {
  const path = join(state, "tickets", "herald", name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `---\n${header.join("\n")}\n---\n# ${name.replace(/\.md$/, "")}: Title\n`);
  return path;
}

/** A settings file in a temp folder with `text` as its content. */
function configWith(text: string): Record<string, string> {
  const file = join(tempDir("guild-config-"), "guild.config.json");
  writeFileSync(file, text);
  return { GUILD_CONFIG: file };
}

test("where: local, where: cloud and no where are added", async () => {
  const { state, env } = setup();
  for (const [name, extra] of [["H-01.md", ["where: local"]], ["H-02.md", ["where: cloud"]], ["H-03.md", []]] as const) {
    const r = await runGuild(["ticket", "add", writeTicket(state, name, [...WORKER_HEADER, ...extra])], { env });
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /queued/);
  }
});

test("any other where is refused in one line naming where", async () => {
  const { state, env } = setup();
  const r = await runGuild(["ticket", "add", writeTicket(state, "H-01.md", [...WORKER_HEADER, "where: moon"])], { env });
  assert.equal(r.code, 1, r.stderr);
  assert.equal(r.stderr.trimEnd().split("\n").length, 1, r.stderr);
  assert.match(r.stderr, /^guild ticket add: where: must be local or cloud, not moon/);
});

test("a Parent Ticket with where is refused", async () => {
  const { state, env } = setup();
  const r = await runGuild(["ticket", "add", writeTicket(state, "P1.md", ["project: herald", "door: two-way", "kind: parent", "children:", "  - H-01", "where: cloud"])], { env });
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, /^guild ticket add: where: not allowed on a Parent Ticket/);
});

test("no cloud setting gives enabled false, 2 Cloud Workers, and 30 minutes", async () => {
  const r = await runGuild(["config"], { env: configWith('{"workers": 1}') });
  assert.equal(r.code, 0, r.stderr);
  const config = JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))) as { cloud: { enabled: boolean; workers: number; minutes: number } };
  assert.deepEqual(config.cloud, { enabled: false, workers: 2, minutes: 30 });
});

test("cloud settings are read, and a bad one is refused naming its key", async () => {
  const ok = await runGuild(["config"], { env: configWith('{"cloud": {"workers": 1, "minutes": 20}}') });
  assert.equal(ok.code, 0, ok.stderr);
  assert.deepEqual((JSON.parse(ok.stdout.slice(ok.stdout.indexOf("{"))) as { cloud: unknown }).cloud, { enabled: false, workers: 1, minutes: 20 });
  for (const [text, reason] of [
    ['{"cloud": {"workers": 0}}', /cloud\.workers must be a whole number of at least 1/],
    ['{"cloud": {"minutes": 2.5}}', /cloud\.minutes must be a whole number of at least 1/],
    ['{"cloud": {"slots": 2}}', /unknown setting cloud\.slots/],
    ['{"cloud": 2}', /cloud must be an object with enabled, workers, and minutes/],
  ] as const) {
    const r = await runGuild(["config"], { env: configWith(text) });
    assert.equal(r.code, 1, `${text}: ${r.stderr}`);
    assert.match(r.stderr, reason);
  }
});
