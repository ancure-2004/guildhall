/**
 * Regression test: `guild adapter install agy` and `guild adapter home-hooks agy`
 * succeed on a fresh `guild init` Home that has no `package.json` and no `guild/bin/guild.ts`.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createFixtureProject, runGuild, tempDir, test } from "../harness.ts";

test("adapter install agy and home-hooks agy succeed on a guild-init Home without package.json or guild/bin/guild.ts", async () => {
  const home = createFixtureProject().dir;
  const userHome = tempDir("guild-user-home-");

  const init = await runGuild(["init", "--yes", "--adapter", "agy"], { cwd: home, env: { HOME: userHome } });
  assert.equal(init.code, 0, init.stderr);
  mkdirSync(join(home, "roles/builder"), { recursive: true });
  writeFileSync(join(home, "roles/builder/builder.md"), "# Builder\n\nBuilds code.\n");
  writeFileSync(join(home, "roles/builder/builder.json"), JSON.stringify({ allow: ["**/*"] }));
  mkdirSync(join(home, "skills"), { recursive: true });
  assert.equal(existsSync(join(home, "package.json")), false);
  assert.equal(existsSync(join(home, "guild/bin/guild.ts")), false);

  const installed = await runGuild(["adapter", "install", "agy"], { env: { GUILD_HOME: home, HOME: userHome } });
  assert.equal(installed.code, 0, installed.stderr);
  const manifest = JSON.parse(readFileSync(join(userHome, ".gemini/config/plugins/guildhall/plugin.json"), "utf8")) as { version?: string };
  assert.ok(typeof manifest.version === "string" && manifest.version.length > 0, "plugin.json has package version");

  const hooks = await runGuild(["adapter", "home-hooks", "agy", home], { env: { GUILD_HOME: home, HOME: userHome } });
  assert.equal(hooks.code, 0, hooks.stderr);
  const hooksJson = JSON.parse(readFileSync(join(home, ".agents/hooks.json"), "utf8")) as {
    "guild-home"?: { PreToolUse: { hooks: { command: string }[] }[] };
  };
  const cmd = hooksJson["guild-home"]?.PreToolUse[0]?.hooks[0]?.command ?? "";
  const match = /'([^']*guild\.(?:ts|js))'/.exec(cmd);
  assert.ok(match && existsSync(match[1]), `hook command points to existing guild bin: ${cmd}`);
});
