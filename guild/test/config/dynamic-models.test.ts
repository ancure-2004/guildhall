import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runGuild, tempDir, test } from "../harness.ts";

/** A temporary Home state folder, Backlog file, and optional fake `agy` binary on PATH. */
function setup(fakeAgyScript?: string): { state: string; env: Record<string, string> } {
  const state = tempDir("guild-state-");
  const backlog = join(tempDir("guild-backlog-"), "backlog.md");
  const env: Record<string, string> = { GUILD_STATE: state, GUILD_BACKLOG: backlog, GUILD_ADAPTER: "agy" };
  if (fakeAgyScript !== undefined) {
    const binDir = tempDir("guild-fake-agy-");
    const binPath = join(binDir, "agy");
    writeFileSync(binPath, `#!/bin/sh\n${fakeAgyScript}\n`, "utf8");
    chmodSync(binPath, 0o755);
    env.PATH = `${binDir}:${process.env.PATH ?? ""}`;
  } else {
    env.PATH = tempDir("guild-empty-path-");
  }
  return { state, env };
}

/** Write a Ticket file under state/tickets/herald/ with the given model slug. */
function writeTicket(state: string, name: string, model: string): string {
  const path = join(state, "tickets", "herald", name);
  mkdirSync(dirname(path), { recursive: true });
  const header = [
    "project: herald",
    "role: builder",
    "playbook: bug-fix",
    `model: ${model}`,
    "door: two-way",
    "red-on-base: yes",
    "seam-tests:",
    "  - pytest tests/backend/test_x.py::test_y",
  ].join("\n");
  writeFileSync(path, `---\n${header}\n---\n# ${name}: Dynamic model test\nfree text...\n`);
  return path;
}

test("accepts a newly listed tab-separated model slug from agy models and rejects invalid slugs", async () => {
  const { state, env } = setup(
    `printf 'Fetching available models...\\ngemini-99-dynamic-low\\tGemini 99 Dynamic (Low)\\nfake agy output\\nno-display-name\\t   \\nUPPERCASE\\tUppercase\\n'`,
  );

  const ok = await runGuild(["ticket", "add", writeTicket(state, "D-01.md", "gemini-99-dynamic-low")], { env });
  assert.equal(ok.code, 0, ok.stderr);

  const bad = await runGuild(["ticket", "add", writeTicket(state, "D-02.md", "not-a-real-model-999")], { env });
  assert.equal(bad.code, 1);
  assert.match(bad.stderr, /unknown model 'not-a-real-model-999'/);

  const garbage = await runGuild(["ticket", "add", writeTicket(state, "D-03.md", "no-display-name")], { env });
  assert.equal(garbage.code, 1);
  assert.match(garbage.stderr, /unknown model 'no-display-name'/);
});

test("falls back gracefully to built-in KNOWN_MODELS when agy models fails", async () => {
  const { state, env } = setup("exit 1");

  const ok = await runGuild(["ticket", "add", writeTicket(state, "D-04.md", "gemini-4-hydrogen-low")], { env });
  assert.equal(ok.code, 0, ok.stderr);

  const bad = await runGuild(["ticket", "add", writeTicket(state, "D-05.md", "not-a-real-model-999")], { env });
  assert.equal(bad.code, 1);
  assert.match(bad.stderr, /unknown model 'not-a-real-model-999'/);
});

test("falls back gracefully to built-in KNOWN_MODELS when agy outputs non-tabbed text", async () => {
  const { state, env } = setup(`printf 'fake agy output\\n'`);

  const ok = await runGuild(["ticket", "add", writeTicket(state, "D-06.md", "gemini-4-hydrogen-low")], { env });
  assert.equal(ok.code, 0, ok.stderr);

  const bad = await runGuild(["ticket", "add", writeTicket(state, "D-07.md", "fake agy output")], { env });
  assert.equal(bad.code, 1);
  assert.match(bad.stderr, /unknown model 'fake agy output'/);
});
