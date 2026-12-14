/**
 * Runner-boxed seam test for `guild project init --from` followed by `guild project check` (spawns bwrap).
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, runSync, tempDir, test } from "../harness.ts";

function envFor(homeDir: string, projectsDir: string): Record<string, string> {
  return {
    GUILD_HOME: homeDir,
    GUILD_PROJECTS_DIR: projectsDir,
  };
}

function initLocalRepo(dir: string): void {
  mkdirSync(dir, { recursive: true });
  runSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
  runSync("git", ["config", "user.email", "test@example.com"], { cwd: dir });
  runSync("git", ["config", "user.name", "Test"], { cwd: dir });
  writeFileSync(join(dir, "README.md"), "# Source\n");
  runSync("git", ["add", "README.md"], { cwd: dir });
  runSync("git", ["commit", "-m", "init"], { cwd: dir });
}

test("guild project init --from <local-non-bare-repo> removes local origin so guild project check passes after committing", async () => {
  const homeDir = tempDir("home-");
  const projectsDir = tempDir("projects-");
  const srcDir = tempDir("local-src-");
  initLocalRepo(srcDir);
  const env = envFor(homeDir, projectsDir);

  const init = await runGuild(["project", "init", "my-app", "--from", srcDir], { env });
  assert.equal(init.code, 0, init.stderr);

  const projDir = join(projectsDir, "my-app");
  assert.equal(runSync("git", ["-C", projDir, "config", "user.email", "test@example.com"]).status, 0);
  assert.equal(runSync("git", ["-C", projDir, "config", "user.name", "Test"]).status, 0);
  assert.equal(runSync("git", ["-C", projDir, "add", "."]).status, 0);
  assert.equal(runSync("git", ["-C", projDir, "commit", "-q", "-m", "scaffold"]).status, 0);

  const check = await runGuild(["project", "check", "my-app"], { env });
  assert.equal(check.code, 0, `stderr: ${check.stderr}\nstdout: ${check.stdout}`);
});
