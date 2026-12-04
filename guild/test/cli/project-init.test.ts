/**
 * Seam tests for `guild project init <name>`.
 * Drives guild as a subprocess with fixture GUILD_HOME and GUILD_PROJECTS_DIR.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, runSync, tempDir, test } from "../harness.ts";

function envFor(homeDir: string, projectsDir: string): Record<string, string> {
  return {
    GUILD_HOME: homeDir,
    GUILD_PROJECTS_DIR: projectsDir,
  };
}

function isExecutable(filePath: string): boolean {
  return (statSync(filePath).mode & 0o111) !== 0;
}

function initLocalRepo(dir: string, originUrl?: string): void {
  mkdirSync(dir, { recursive: true });
  runSync("git", ["init"], { cwd: dir });
  runSync("git", ["config", "user.email", "test@example.com"], { cwd: dir });
  runSync("git", ["config", "user.name", "Test"], { cwd: dir });
  writeFileSync(join(dir, "README.md"), "# Source\n");
  runSync("git", ["add", "README.md"], { cwd: dir });
  runSync("git", ["commit", "-m", "init"], { cwd: dir });
  if (originUrl) {
    runSync("git", ["remote", "add", "origin", originUrl], { cwd: dir });
  }
}

test("guild project init scaffolds a brand-new git repo and runs check", async () => {
  const homeDir = tempDir("home-");
  const projectsDir = tempDir("projects-");

  const r = await runGuild(["project", "init", "alpha", "--no-check"], { env: envFor(homeDir, projectsDir) });
  assert.equal(r.code, 0, r.stderr);

  const projDir = join(projectsDir, "alpha");
  assert.equal(existsSync(join(projDir, ".git")), true);
  assert.equal(isExecutable(join(projDir, "setup")), true);
  assert.equal(isExecutable(join(projDir, "verify")), true);
  assert.equal(existsSync(join(projDir, "checks", "lint.json")), true);
  assert.deepEqual(JSON.parse(readFileSync(join(projDir, "checks", "servers.json"), "utf8")), { servers: [] });
  assert.equal(existsSync(join(projDir, "GLOSSARY.md")), true);
  assert.equal(existsSync(join(projDir, "AGENTS.md")), true);
  assert.equal(existsSync(join(projDir, ".github", "workflows", "ci.yml")), true);

  const card = readFileSync(join(homeDir, "cards", "alpha.md"), "utf8");
  assert.match(card, /tickets:\s*local/);

  const status = runSync("git", ["-C", projDir, "status", "--porcelain"], { encoding: "utf8" }).stdout;
  assert.notEqual(status.trim(), "");
});

test("guild project init --from clones local repo, preserves GitHub origin, and leaves source untouched", async () => {
  const homeDir = tempDir("home-");
  const projectsDir = tempDir("projects-");
  const sourceDir = tempDir("source-");
  const githubOrigin = "https://github.com/example/beta.git";
  initLocalRepo(sourceDir, githubOrigin);

  const r = await runGuild(["project", "init", "beta", "--from", sourceDir, "--no-check"], {
    env: envFor(homeDir, projectsDir),
  });
  assert.equal(r.code, 0, r.stderr);

  const projDir = join(projectsDir, "beta");
  const clonedOrigin = runSync("git", ["-C", projDir, "remote", "get-url", "origin"], { encoding: "utf8" }).stdout.trim();
  assert.equal(clonedOrigin, githubOrigin);
  assert.equal(existsSync(join(sourceDir, "setup")), false);

  const card = readFileSync(join(homeDir, "cards", "beta.md"), "utf8");
  assert.match(card, /tickets:\s*github/);
});

test("guild project init skips existing files unless --force is passed", async () => {
  const homeDir = tempDir("home-");
  const projectsDir = tempDir("projects-");
  const projDir = join(projectsDir, "gamma");
  initLocalRepo(projDir);
  writeFileSync(join(projDir, "setup"), "#!/usr/bin/env bash\n# custom\nexit 0\n", { mode: 0o755 });

  const r1 = await runGuild(["project", "init", "gamma", "--no-check"], {
    env: envFor(homeDir, projectsDir),
  });
  assert.equal(r1.code, 0, r1.stderr);
  assert.match(readFileSync(join(projDir, "setup"), "utf8"), /# custom/);

  const r2 = await runGuild(["project", "init", "gamma", "--force", "--no-check"], {
    env: envFor(homeDir, projectsDir),
  });
  assert.equal(r2.code, 0, r2.stderr);
  assert.doesNotMatch(readFileSync(join(projDir, "setup"), "utf8"), /# custom/);
});

test("guild project init respects --no-verify, --no-docs, --no-ci, and --tickets", async () => {
  const homeDir = tempDir("home-");
  const projectsDir = tempDir("projects-");

  const r = await runGuild(
    ["project", "init", "delta", "--no-verify", "--no-docs", "--no-ci", "--tickets", "github", "--no-check"],
    { env: envFor(homeDir, projectsDir) },
  );
  assert.equal(r.code, 0, r.stderr);

  const projDir = join(projectsDir, "delta");
  assert.equal(isExecutable(join(projDir, "verify")), true);
  assert.match(readFileSync(join(projDir, "verify"), "utf8"), /exit 0/);
  assert.equal(existsSync(join(projDir, "GLOSSARY.md")), false);
  assert.equal(existsSync(join(projDir, "AGENTS.md")), false);
  assert.equal(existsSync(join(projDir, ".github", "workflows", "ci.yml")), false);
  assert.match(readFileSync(join(homeDir, "cards", "delta.md"), "utf8"), /tickets:\s*github/);
});

test("guild project init rejects invalid flags with exit code 1", async () => {
  const homeDir = tempDir("home-");
  const projectsDir = tempDir("projects-");

  const r1 = await runGuild(["project", "init", "eps", "--bogus"], { env: envFor(homeDir, projectsDir) });
  assert.equal(r1.code, 1);

  const r2 = await runGuild(["project", "init", "eps", "--tickets", "jira"], { env: envFor(homeDir, projectsDir) });
  assert.equal(r2.code, 1);

  const r3 = await runGuild(["project", "init", "eps", "--from"], { env: envFor(homeDir, projectsDir) });
  assert.equal(r3.code, 1);
});
