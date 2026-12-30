/**
 * Seam tests for `.guild/` public brain and private Home state scaffolding in `guild project init`.
 */
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { runGuild, tempDir, test } from "../harness.ts";

function envFor(homeDir: string, projectsDir: string): Record<string, string> {
  return {
    GUILD_HOME: homeDir,
    GUILD_PROJECTS_DIR: projectsDir,
  };
}

test("guild project init creates public .guild/* in repo and private notes.md/MEMORY.md/topics/ in Home", async () => {
  const homeDir = tempDir("home-");
  const projectsDir = tempDir("projects-");

  const r = await runGuild(["project", "init", "alpha", "--no-check"], { env: envFor(homeDir, projectsDir) });
  assert.equal(r.code, 0, r.stderr);

  const projDir = join(projectsDir, "alpha");
  assert.equal(existsSync(join(projDir, ".guild", "PRINCIPLES.md")), true);
  assert.equal(existsSync(join(projDir, ".guild", "GOALS.md")), true);
  assert.equal(existsSync(join(projDir, ".guild", "preferences.md")), true);

  assert.equal(existsSync(join(projDir, "notes.md")), false);
  assert.equal(existsSync(join(projDir, "MEMORY.md")), false);
  assert.equal(existsSync(join(projDir, ".guild", "notes.md")), false);
  assert.equal(existsSync(join(projDir, ".guild", "MEMORY.md")), false);

  const privateDir = join(homeDir, "state", "projects", "alpha");
  assert.equal(existsSync(join(privateDir, "notes.md")), true);
  assert.equal(existsSync(join(privateDir, "MEMORY.md")), true);
  assert.equal(existsSync(join(privateDir, "topics")), true);
  assert.equal(statSync(join(privateDir, "topics")).isDirectory(), true);
});
