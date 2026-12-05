import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, tempDir, test } from "../harness.ts";

test("guild init <tmp> --yes --adapter none --no-git creates starter files, Chief skills, and home pointer", async () => {
  const fakeHome = realpathSync(tempDir("guild-user-home-"));
  const target = realpathSync(tempDir("guild-home-init-"));

  const r = await runGuild(["init", target, "--yes", "--adapter", "none", "--no-git"], {
    cwd: fakeHome,
    env: { HOME: fakeHome },
  });
  assert.equal(r.code, 0, r.stderr);

  for (const rel of [
    "AGENTS.md",
    "ABOUT_ME.md",
    "guild.config.json",
    ".gitignore",
    "roles",
    "playbooks",
    "skills/guild-tickets",
    "skills/project-onboard",
    "standards/base.md",
    "backlog",
    "cards",
    "projects",
    "state",
    "evidence",
    "ideas",
  ]) {
    assert.ok(existsSync(join(target, rel)), `expected ${rel} in ${target}`);
  }

  const pointer = join(fakeHome, ".config", "guildhall", "home");
  assert.ok(existsSync(pointer), "expected ~/.config/guildhall/home pointer");
  assert.equal(readFileSync(pointer, "utf8").trim(), target);

  const unrelatedDir = realpathSync(tempDir("guild-unrelated-"));
  const today = await runGuild(["today"], {
    cwd: unrelatedDir,
    env: { HOME: fakeHome },
  });
  assert.equal(today.code, 0, today.stderr);
});

test("guild init refuses re-init on an already-initialized Home without overwriting ABOUT_ME.md", async () => {
  const fakeHome = realpathSync(tempDir("guild-user-home-reinit-"));
  const target = realpathSync(tempDir("guild-home-reinit-"));

  const first = await runGuild(["init", target, "--yes", "--adapter", "none", "--no-git"], {
    cwd: fakeHome,
    env: { HOME: fakeHome },
  });
  assert.equal(first.code, 0, first.stderr);

  const aboutMePath = join(target, "ABOUT_ME.md");
  writeFileSync(aboutMePath, "# Custom About Me\nKeep this.\n", "utf8");

  const second = await runGuild(["init", target, "--yes", "--adapter", "none", "--no-git"], {
    cwd: fakeHome,
    env: { HOME: fakeHome },
  });
  assert.equal(second.code, 1);
  assert.equal(readFileSync(aboutMePath, "utf8"), "# Custom About Me\nKeep this.\n");
});
