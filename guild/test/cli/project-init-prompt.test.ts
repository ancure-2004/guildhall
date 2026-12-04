/**
 * Seam tests for interactive TTY prompts in `guild project init <name>`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, tempDir, test } from "../harness.ts";

function envFor(homeDir: string, projectsDir: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    GUILD_HOME: homeDir,
    GUILD_PROJECTS_DIR: projectsDir,
    ...extra,
  };
}

test("guild project init prompts interactively when TTY is forced and applies answers", async () => {
  const homeDir = tempDir("home-");
  const projectsDir = tempDir("projects-");

  const input = ["", "n", "n", "y", "local"].join("\n") + "\n";
  const r = await runGuild(["project", "init", "beta", "--no-check"], {
    env: envFor(homeDir, projectsDir, { GUILD_FORCE_TTY: "1" }),
    input,
  });
  assert.equal(r.code, 0, r.stderr);

  const projDir = join(projectsDir, "beta");
  assert.equal(existsSync(join(projDir, ".git")), true);
  assert.equal(existsSync(join(projDir, ".github", "workflows", "ci.yml")), false);
  assert.match(readFileSync(join(projDir, "verify"), "utf8"), /exit 0/);
  assert.equal(existsSync(join(projDir, "GLOSSARY.md")), true);
  assert.equal(existsSync(join(projDir, "AGENTS.md")), true);

  const card = readFileSync(join(homeDir, "cards", "beta.md"), "utf8");
  assert.match(card, /tickets: local/);
});

test("guild project init skips prompts for options already passed via flags", async () => {
  const homeDir = tempDir("home-");
  const projectsDir = tempDir("projects-");

  const input = ["", "n", "n"].join("\n") + "\n";
  const r = await runGuild(["project", "init", "gamma", "--no-check", "--no-ci", "--tickets", "local"], {
    env: envFor(homeDir, projectsDir, { GUILD_FORCE_TTY: "1" }),
    input,
  });
  assert.equal(r.code, 0, r.stderr);

  const projDir = join(projectsDir, "gamma");
  assert.equal(existsSync(join(projDir, ".github", "workflows", "ci.yml")), false);
  assert.match(readFileSync(join(projDir, "verify"), "utf8"), /exit 0/);
  assert.equal(existsSync(join(projDir, "GLOSSARY.md")), false);
  assert.equal(existsSync(join(projDir, "AGENTS.md")), false);

  const card = readFileSync(join(homeDir, "cards", "gamma.md"), "utf8");
  assert.match(card, /tickets: local/);
});

test("guild project init with --yes never reads stdin even when TTY is forced", async () => {
  const homeDir = tempDir("home-");
  const projectsDir = tempDir("projects-");

  const r = await runGuild(["project", "init", "delta", "--no-check", "--yes"], {
    env: envFor(homeDir, projectsDir, { GUILD_FORCE_TTY: "1" }),
    unreadableStdin: true,
  });
  assert.equal(r.code, 0, r.stderr);

  const projDir = join(projectsDir, "delta");
  assert.equal(existsSync(join(projDir, ".github", "workflows", "ci.yml")), true);
  assert.equal(existsSync(join(projDir, "verify")), true);
});

test("guild project init non-TTY never reads stdin", async () => {
  const homeDir = tempDir("home-");
  const projectsDir = tempDir("projects-");

  const r = await runGuild(["project", "init", "epsilon", "--no-check"], {
    env: envFor(homeDir, projectsDir),
    unreadableStdin: true,
  });
  assert.equal(r.code, 0, r.stderr);

  const projDir = join(projectsDir, "epsilon");
  assert.equal(existsSync(join(projDir, ".github", "workflows", "ci.yml")), true);
  assert.equal(existsSync(join(projDir, "verify")), true);
});
