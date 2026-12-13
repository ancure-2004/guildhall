/**
 * agy Home hooks (ticket 07): `guild adapter home-hooks agy <dir>` writes the
 * Chief's Backlog Rail into the Home's `.agents/hooks.json`, agy's workspace
 * hooks file, and hides it from git. agy never runs: the registered command is
 * run the way agy runs it (`sh -c`, cwd = the folder holding hooks.json).
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { runSync, test, createFixtureProject, GUILD_BIN, HOME_ROOT, runGuild, tempDir } from "../harness.ts";

type Handler = { command: string };
/** A hooks file: the Chief's entry, if written, next to anything else there. */
type HooksFile = { "guild-home"?: { PreToolUse: { matcher: string; hooks: Handler[] }[] } } & Record<string, unknown>;

function readHooks(dir: string): HooksFile {
  return JSON.parse(readFileSync(join(dir, ".agents/hooks.json"), "utf8")) as HooksFile;
}

/** Run the registered command the way agy does, on one PreToolUse call. */
function runHook(command: string, hooksDir: string, name: string, args: Record<string, unknown>): Record<string, string> {
  const bin = tempDir("guild-hook-bin-");
  writeFileSync(join(bin, "guild"), `#!/bin/sh\nexec "${process.execPath}" "${GUILD_BIN}" "$@"\n`);
  chmodSync(join(bin, "guild"), 0o755);
  const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ""}`, GUILD_HOME: HOME_ROOT };
  const payload = { hookEventName: "PreToolUse", cwd: HOME_ROOT, toolCall: { id: "1", name, args } };
  const r = runSync("sh", ["-c", command], { cwd: hooksDir, env, input: JSON.stringify(payload), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as Record<string, string>;
}

test("home-hooks writes .agents/hooks.json whose PreToolUse runs the Chief's Backlog Rail on edit and shell tools only", async () => {
  const home = createFixtureProject().dir;
  const r = await runGuild(["adapter", "home-hooks", "agy", home]);
  assert.equal(r.code, 0, r.stderr);
  const entry = readHooks(home)["guild-home"]?.PreToolUse[0];
  assert.ok(entry, "hooks.json has the guild-home PreToolUse entry");
  const matcher = new RegExp(entry.matcher);
  for (const tool of ["edit_file", "write_file", "write_to_file", "run_command"]) assert.ok(matcher.test(tool), tool);
  for (const tool of ["read_file", "search_web", "manage_task"]) assert.ok(!matcher.test(tool), tool);
  const command = entry.hooks[0].command;
  const hooksDir = join(home, ".agents");
  assert.equal(runHook(command, hooksDir, "edit_file", { Path: join(HOME_ROOT, "backlog/backlog.md") }).decision, "deny");
  assert.deepEqual(runHook(command, hooksDir, "edit_file", { Path: join(HOME_ROOT, "README.md") }), { decision: "ask" });
});

test("the Home hooks file never shows in git status, and a second run changes nothing", async () => {
  const home = createFixtureProject().dir;
  assert.equal((await runGuild(["adapter", "home-hooks", "agy", home])).code, 0);
  const status = runSync("git", ["status", "--porcelain"], { cwd: home, encoding: "utf8" });
  assert.equal(status.stdout, "");
  const second = await runGuild(["adapter", "home-hooks", "agy", home]);
  assert.equal(second.code, 0, second.stderr);
  assert.equal(second.stdout.trim(), "no changes");
});

test("home-hooks keeps other entries in the hooks file", async () => {
  const home = createFixtureProject().dir;
  mkdirSync(join(home, ".agents"));
  writeFileSync(join(home, ".agents/hooks.json"), JSON.stringify({ mine: { Stop: [] } }));
  assert.equal((await runGuild(["adapter", "home-hooks", "agy", home])).code, 0);
  const hooks = readHooks(home);
  assert.deepEqual(hooks.mine, { Stop: [] });
  assert.ok(hooks["guild-home"]);
});

test("a folder that is not a git checkout is refused for home-hooks", async () => {
  const r = await runGuild(["adapter", "home-hooks", "agy", tempDir("not-git-")]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /not a git checkout/);
});
