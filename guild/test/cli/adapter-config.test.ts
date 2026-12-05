import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, runGuild, tempDir } from "../harness.ts";

/** A settings file in a temp folder with `text` as its content. */
function configWith(text: string): Record<string, string> {
  const file = join(tempDir("guild-adapter-config-"), "guild.config.json");
  writeFileSync(file, text);
  return { GUILD_CONFIG: file };
}

test("guild config defaults adapter to agy and reviewer.adapter to adapter", async () => {
  const r = await runGuild(["config"], { env: { GUILD_CONFIG: join(tempDir("guild-adapter-config-"), "missing.json") } });
  assert.equal(r.code, 0, r.stderr);
  const cfg = JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))) as {
    adapter: string;
    reviewer: { adapter?: string; model?: string; fastModel?: string };
  };
  assert.equal(cfg.adapter, "agy");
  assert.equal(cfg.reviewer.adapter, "agy");
  assert.equal(cfg.reviewer.model, "gemini-4-hydrogen-medium");
  assert.equal(cfg.reviewer.fastModel, "gemini-4-hydrogen-low");
});

test("guild config resolves reviewer model defaults per adapter", async () => {
  const claude = await runGuild(["config"], { env: configWith('{"adapter": "claude-code"}') });
  assert.equal(claude.code, 0, claude.stderr);
  const claudeCfg = JSON.parse(claude.stdout.slice(claude.stdout.indexOf("{"))) as {
    adapter: string;
    reviewer: { adapter?: string; model?: string; fastModel?: string };
  };
  assert.equal(claudeCfg.adapter, "claude-code");
  assert.equal(claudeCfg.reviewer.adapter, "claude-code");
  assert.equal(claudeCfg.reviewer.model, "sonnet");
  assert.equal(claudeCfg.reviewer.fastModel, "haiku");

  const opencode = await runGuild(["config"], { env: configWith('{"adapter": "opencode"}') });
  assert.equal(opencode.code, 0, opencode.stderr);
  const opencodeCfg = JSON.parse(opencode.stdout.slice(opencode.stdout.indexOf("{"))) as {
    adapter: string;
    reviewer: { adapter?: string; model?: string; fastModel?: string };
  };
  assert.equal(opencodeCfg.adapter, "opencode");
  assert.equal(opencodeCfg.reviewer.adapter, "opencode");
  assert.equal(opencodeCfg.reviewer.model, undefined);
  assert.equal(opencodeCfg.reviewer.fastModel, undefined);

  const mixed = await runGuild(["config"], { env: configWith('{"adapter": "agy", "reviewer": {"adapter": "claude-code"}}') });
  assert.equal(mixed.code, 0, mixed.stderr);
  const mixedCfg = JSON.parse(mixed.stdout.slice(mixed.stdout.indexOf("{"))) as {
    adapter: string;
    reviewer: { adapter?: string; model?: string; fastModel?: string };
  };
  assert.equal(mixedCfg.adapter, "agy");
  assert.equal(mixedCfg.reviewer.adapter, "claude-code");
  assert.equal(mixedCfg.reviewer.model, "sonnet");
  assert.equal(mixedCfg.reviewer.fastModel, "haiku");
});

test("guild init --adapter claude-code writes adapter and reviewer defaults; --adapter claude fails with hint", async () => {
  const homeDir = join(tempDir("guild-init-adapter-"), "home");
  const fakeUserHome = tempDir("guild-init-user-");
  const ok = await runGuild(["init", homeDir, "--yes", "--no-git", "--adapter", "claude-code"], {
    env: { HOME: fakeUserHome },
  });
  assert.equal(ok.code, 0, ok.stderr);
  const written = JSON.parse(readFileSync(join(homeDir, "guild.config.json"), "utf8")) as {
    adapter?: string;
    reviewer?: { model?: string; fastModel?: string };
  };
  assert.equal(written.adapter, "claude-code");
  assert.equal(written.reviewer?.model, "sonnet");
  assert.equal(written.reviewer?.fastModel, "haiku");

  const badHome = join(tempDir("guild-init-bad-"), "home");
  const bad = await runGuild(["init", badHome, "--yes", "--no-git", "--adapter", "claude"], {
    env: { HOME: fakeUserHome },
  });
  assert.notEqual(bad.code, 0);
  assert.match(bad.stderr, /claude-code/);
});
