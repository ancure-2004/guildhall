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
  runSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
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
  assert.equal(existsSync(join(projDir, "checks", "lint.json")), false);
  assert.deepEqual(JSON.parse(readFileSync(join(projDir, "checks", "servers.json"), "utf8")), { servers: [] });
  assert.equal(existsSync(join(projDir, "GLOSSARY.md")), true);
  assert.equal(existsSync(join(projDir, "AGENTS.md")), true);
  assert.equal(existsSync(join(projDir, ".github", "workflows", "ci.yml")), true);

  const card = readFileSync(join(homeDir, "cards", "alpha.md"), "utf8");
  assert.match(card, /tickets:\s*local/);

  const status = runSync("git", ["-C", projDir, "status", "--porcelain"], { encoding: "utf8" }).stdout;
  assert.notEqual(status.trim(), "");
});

test("guild project init without --no-check prints commit hint instead of failing on uncommitted files", async () => {
  const homeDir = tempDir("home-");
  const projectsDir = tempDir("projects-");

  const r = await runGuild(["project", "init", "brandnew"], { env: envFor(homeDir, projectsDir) });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /next: commit \(and push if using a remote\) the scaffolded files in brandnew, then run `guild project check brandnew`/);
});

test("guild project init uses npm install when package.json lacks package-lock.json", async () => {
  const homeDir = tempDir("home-");
  const projectsDir = tempDir("projects-");
  const projDir = join(projectsDir, "nodeapp");
  initLocalRepo(projDir);
  writeFileSync(join(projDir, "package.json"), '{"name":"nodeapp"}\n');

  const r = await runGuild(["project", "init", "nodeapp", "--no-check"], { env: envFor(homeDir, projectsDir) });
  assert.equal(r.code, 0, r.stderr);
  const setup = readFileSync(join(projDir, "setup"), "utf8");
  assert.match(setup, /npm install/);
  assert.doesNotMatch(setup, /npm ci/);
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

test("guild project init auto-detects setup and verify for Node, Python, Go, and respects --no-verify", async () => {
  const homeDir = tempDir("home-");
  const projectsDir = tempDir("projects-");
  const env = envFor(homeDir, projectsDir);

  const makeSource = (files: Record<string, string>): string => {
    const src = tempDir("src-");
    for (const [k, v] of Object.entries(files)) writeFileSync(join(src, k), v);
    runSync("git", ["init", "-q", "-b", "main"], { cwd: src });
    runSync("git", ["config", "user.email", "t@example.com"], { cwd: src });
    runSync("git", ["config", "user.name", "T"], { cwd: src });
    runSync("git", ["add", "."], { cwd: src });
    runSync("git", ["commit", "-q", "-m", "init"], { cwd: src });
    return src;
  };

  const nodeSrc = makeSource({
    "package.json": JSON.stringify({ scripts: { test: "vitest", typecheck: "tsc", lint: "eslint" } }),
    "pnpm-lock.yaml": "",
  });
  await runGuild(["project", "init", "node-app", "--from", nodeSrc], { env });
  assert.match(readFileSync(join(projectsDir, "node-app", "setup"), "utf8"), /pnpm install --frozen-lockfile/);
  const nodeVerify = readFileSync(join(projectsDir, "node-app", "verify"), "utf8");
  assert.match(nodeVerify, /npm test/);
  assert.match(nodeVerify, /npm run typecheck/);
  assert.match(nodeVerify, /npm run lint/);

  await runGuild(["project", "init", "node-noverify", "--from", nodeSrc, "--no-verify"], { env });
  assert.match(readFileSync(join(projectsDir, "node-noverify", "verify"), "utf8"), /exit 0/);

  const pySrc = makeSource({ "pyproject.toml": "[project]\nname = 'py'\n" });
  await runGuild(["project", "init", "py-app", "--from", pySrc], { env });
  assert.match(readFileSync(join(projectsDir, "py-app", "verify"), "utf8"), /pytest/);

  const goSrc = makeSource({ "go.mod": "module example.com/go\n" });
  await runGuild(["project", "init", "go-app", "--from", goSrc], { env });
  assert.match(readFileSync(join(projectsDir, "go-app", "verify"), "utf8"), /go test \.\//);
});

test("guild project init writes cards/<name>.md inside HOME_ROOT even when cwd is outside HOME_ROOT", async () => {
  const homeDir = tempDir("home-");
  const projectsDir = tempDir("projects-");
  const outsideCwd = tempDir("outside-cwd-");
  writeFileSync(join(homeDir, "guild.config.json"), "{}\n");
  const r = await runGuild(["project", "init", "from-outside", "--no-check"], {
    cwd: outsideCwd,
    env: envFor(homeDir, projectsDir),
  });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(existsSync(join(homeDir, "cards", "from-outside.md")), true);
  assert.equal(existsSync(join(outsideCwd, "cards", "from-outside.md")), false);
});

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
