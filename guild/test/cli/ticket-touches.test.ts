import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, runGuild, tempDir } from "../harness.ts";

/** A valid header with no `touches:`; the tests add it. */
const HEADER = ["project: herald", "role: builder", "playbook: bug-fix", "model: gemini-4-hydrogen-low", "door: two-way", "red-on-base: no"];

/** Run `guild ticket add` on a Ticket file with this header (plus `extra` lines) in a fresh state folder. */
async function add(extra: string[]) {
  const state = tempDir("guild-state-");
  const env = { GUILD_STATE: state, GUILD_BACKLOG: join(tempDir("guild-list-"), "list.md") };
  const path = join(state, "tickets", "herald", "H-02.md");
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `---\n${[...HEADER, ...extra].join("\n")}\n---\n# H-02: Short title\n`);
  return runGuild(["ticket", "add", path], { env });
}

/** Asserts a one-line refusal that names `touches`. */
function assertRefused(r: { code: number | null; stderr: string }): void {
  assert.equal(r.code, 1, r.stderr);
  assert.equal(r.stderr.trimEnd().split("\n").length, 1, r.stderr);
  assert.match(r.stderr, /^guild ticket add: touches/);
}

test("a Ticket with a touches list of relative paths is added", async () => {
  const r = await add(["touches:", "  - guild/src/a.ts", "  - docs/b.md"]);
  assert.equal(r.code, 0, r.stderr);
});

test("a Ticket without touches is still added", async () => {
  const r = await add([]);
  assert.equal(r.code, 0, r.stderr);
});

test("touches written on one line is refused", async () => {
  assertRefused(await add(["touches: guild/src/a.ts"]));
});

test("touches with an empty entry is refused", async () => {
  assertRefused(await add(["touches:", "  - guild/src/a.ts", "  -"]));
});

test("touches with an absolute path is refused", async () => {
  assertRefused(await add(["touches:", "  - /etc/passwd"]));
});

test("touches with a .. segment is refused", async () => {
  assertRefused(await add(["touches:", "  - guild/../../x.ts"]));
});

test("touches given twice is refused", async () => {
  assertRefused(await add(["touches:", "  - a.ts", "touches:", "  - b.ts"]));
});
