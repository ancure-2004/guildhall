/**
 * CLI seam tests for `guild dispatch` (Step 4.1, Spec 0011).
 * Drives the `guild` CLI against a temp Home with a fixture Project (`tickets: local`)
 * so standalone fast-dispatch Tickets are verified without touching live GitHub.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createFixtureProject, runGuild, tempDir, test } from "../harness.ts";

function setupDispatchHome(): { state: string; projects: string; cards: string; env: Record<string, string> } {
  const root = tempDir("guild-dispatch-");
  const state = join(root, "state");
  const projects = join(root, "projects");
  const cards = join(root, "cards");
  mkdirSync(state, { recursive: true });
  mkdirSync(projects, { recursive: true });
  mkdirSync(cards, { recursive: true });
  const fixture = createFixtureProject({ files: { "src/a.ts": "export const a = 1;\n" } });
  symlinkSync(fixture.dir, join(projects, "herald"));
  writeFileSync(join(cards, "herald.md"), "tickets: local\n");
  const env: Record<string, string> = {
    GUILD_STATE: state,
    GUILD_PROJECTS_DIR: projects,
    GUILD_CARDS_DIR: cards,
  };
  return { state, projects, cards, env };
}

test("guild dispatch queues a standalone Ticket with no Parent Ticket", async () => {
  const h = setupDispatchHome();
  const r = await runGuild(["dispatch", "herald", "Fix login button spacing"], { env: h.env });
  assert.equal(r.code, 0, r.stderr || r.stdout);
  assert.match(r.stdout, /Dispatched dispatch-fix-login-button-spacing-[0-9a-f]{6}/);

  const ticketsDir = join(h.state, "tickets", "herald");
  const files = readdirSync(ticketsDir);
  assert.equal(files.length, 1);
  const body = readFileSync(join(ticketsDir, files[0]), "utf8");
  assert.doesNotMatch(body, /^parent:/m);
  assert.match(body, /^project: herald$/m);
  assert.match(body, /^red-on-base: no$/m);
  assert.match(body, /^door: two-way$/m);
  assert.match(body, /Fix login button spacing/);

  const today = await runGuild(["today"], { env: h.env });
  assert.equal(today.code, 0, today.stderr);
  assert.match(today.stdout, /dispatch-fix-login-button-spacing-/);
});

test("guild dispatch applies --mode, --adapter, and --door flags", async () => {
  const h = setupDispatchHome();
  const r = await runGuild(
    ["dispatch", "herald", "Add health endpoint", "--mode", "local", "--adapter", "opencode", "--door", "one-way"],
    { env: h.env },
  );
  assert.equal(r.code, 0, r.stderr || r.stdout);

  const ticketsDir = join(h.state, "tickets", "herald");
  const files = readdirSync(ticketsDir);
  assert.equal(files.length, 1);
  const body = readFileSync(join(ticketsDir, files[0]), "utf8");
  assert.match(body, /^where: local$/m);
  assert.match(body, /^adapter: opencode$/m);
  assert.match(body, /^door: one-way$/m);
});

test("guild dispatch --dry-run prints the Ticket without writing files or queuing", async () => {
  const h = setupDispatchHome();
  const r = await runGuild(["dispatch", "herald", "Check spacing", "--dry-run"], { env: h.env });
  assert.equal(r.code, 0, r.stderr || r.stdout);
  assert.match(r.stdout, /Dry run: dispatch-check-spacing-/);
  assert.match(r.stdout, /^project: herald$/m);
  assert.equal(existsSync(join(h.state, "tickets", "herald")), false);
});

test("guild dispatch rejects missing prompt, unknown project, and invalid flags", async () => {
  const h = setupDispatchHome();

  const missing = await runGuild(["dispatch", "herald"], { env: h.env });
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /usage: guild dispatch/);

  const unknown = await runGuild(["dispatch", "no-such-project", "Do work"], { env: h.env });
  assert.equal(unknown.code, 1);
  assert.match(unknown.stderr, /unknown project: no-such-project/);

  const badMode = await runGuild(["dispatch", "herald", "Do work", "--mode", "mars"], { env: h.env });
  assert.equal(badMode.code, 1);
  assert.match(badMode.stderr, /--mode must be cloud or local/);

  const badAdapter = await runGuild(["dispatch", "herald", "Do work", "--adapter", "vim"], { env: h.env });
  assert.equal(badAdapter.code, 1);
  assert.match(badAdapter.stderr, /--adapter must be/);

  const badDoor = await runGuild(["dispatch", "herald", "Do work", "--door", "revolving"], { env: h.env });
  assert.equal(badDoor.code, 1);
  assert.match(badDoor.stderr, /--door must be one-way or two-way/);
});

test("guild dispatch uses worker.defaultModel from config and allows --model override", async () => {
  const h = setupDispatchHome();
  const configFile = join(tempDir("guild-dispatch-cfg-"), "guild.config.json");
  writeFileSync(configFile, JSON.stringify({ worker: { defaultModel: "gemini-4-hydrogen-low" } }));
  const env = { ...h.env, GUILD_CONFIG: configFile };

  const fromConfig = await runGuild(["dispatch", "herald", "Use default model", "--dry-run"], { env });
  assert.equal(fromConfig.code, 0, fromConfig.stderr || fromConfig.stdout);
  assert.match(fromConfig.stdout, /^model: gemini-4-hydrogen-low$/m);

  const overridden = await runGuild(["dispatch", "herald", "Use explicit model", "--model", "gemini-4-hydrogen-medium", "--dry-run"], { env });
  assert.equal(overridden.code, 0, overridden.stderr || overridden.stdout);
  assert.match(overridden.stdout, /^model: gemini-4-hydrogen-medium$/m);
});

test("guild dispatch writes visual: no by default and visual: yes with --visual", async () => {
  const h = setupDispatchHome();
  const off = await runGuild(["dispatch", "herald", "Text change", "--dry-run"], { env: h.env });
  assert.equal(off.code, 0, off.stderr || off.stdout);
  assert.match(off.stdout, /^visual: no$/m);

  const on = await runGuild(["dispatch", "herald", "UI spacing tweak", "--visual", "--dry-run"], { env: h.env });
  assert.equal(on.code, 0, on.stderr || on.stdout);
  assert.match(on.stdout, /^visual: yes$/m);
});
