import assert from "node:assert/strict";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test, runGuild, tempDir } from "../harness.ts";

function makeHome(config: Record<string, unknown> = { workers: 2 }): string {
  const dir = realpathSync(tempDir("guild-home-root-"));
  writeFileSync(join(dir, "guild.config.json"), JSON.stringify(config));
  return dir;
}

test("GUILD_HOME overrides cwd and pointer file", async () => {
  const guildHome = makeHome();
  const otherHome = makeHome();
  const r = await runGuild(["config"], { cwd: otherHome, env: { GUILD_HOME: guildHome } });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.split("\n")[0], join(guildHome, "guild.config.json"));
});

test("walks up from cwd to find guild.config.json", async () => {
  const home = makeHome();
  const nested = join(home, "projects", "demo", "sub");
  mkdirSync(nested, { recursive: true });
  const r = await runGuild(["config"], { cwd: nested });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.split("\n")[0], join(home, "guild.config.json"));
});

test("falls back to ~/.config/guildhall/home pointer when cwd has no guild.config.json", async () => {
  const targetHome = makeHome();
  const fakeHome = tempDir("guild-fake-home-");
  const pointerDir = join(fakeHome, ".config", "guildhall");
  mkdirSync(pointerDir, { recursive: true });
  writeFileSync(join(pointerDir, "home"), `${targetHome}\n`);
  const emptyCwd = tempDir("guild-empty-cwd-");
  const r = await runGuild(["config"], { cwd: emptyCwd, env: { HOME: fakeHome } });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.split("\n")[0], join(targetHome, "guild.config.json"));
});

test("guild --version prints package version even when active Home has no package.json", async () => {
  const { version } = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../../package.json"), "utf8")) as { version: string };
  const emptyHome = makeHome();
  const r = await runGuild(["--version"], { env: { GUILD_HOME: emptyHome } });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.trim(), version);
});
