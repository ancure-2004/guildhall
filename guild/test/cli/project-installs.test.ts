/**
 * Seam tests for `guild project installs <name>` (IB.2).
 * Drives guild as a subprocess with a temp Project and GUILD_STATE.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, tempDir, test } from "../harness.ts";
import { runSync } from "../processes.ts";

function initGitRepo(dir: string): void {
  runSync("git", ["init", "-b", "main"], { cwd: dir });
  runSync("git", ["config", "user.name", "Test"], { cwd: dir });
  runSync("git", ["config", "user.email", "test@example.com"], { cwd: dir });
  const originDir = tempDir("origin-");
  runSync("git", ["init", "--bare", "-b", "main"], { cwd: originDir });
  runSync("git", ["remote", "add", "origin", originDir], { cwd: dir });
}

test("guild project installs prints 'no installs set' when Project has no installs in settings", async () => {
  const projectsDir = tempDir("projects-");
  const stateDir = tempDir("state-");
  const projDir = join(projectsDir, "myproj");
  mkdirSync(projDir, { recursive: true });
  initGitRepo(projDir);

  const projSettingsDir = join(stateDir, "projects");
  mkdirSync(projSettingsDir, { recursive: true });
  writeFileSync(join(projSettingsDir, "myproj.json"), JSON.stringify({}));

  const r = await runGuild(["project", "installs", "myproj"], {
    env: { GUILD_PROJECTS_DIR: projectsDir, GUILD_STATE: stateDir },
  });

  assert.equal(r.code, 0);
  assert.equal(r.stdout.trim(), "no installs set");
});

test("two lockfiles give the same hash twice, and changing content on origin/main changes hash", async () => {
  const projectsDir = tempDir("projects-");
  const stateDir = tempDir("state-");
  const projDir = join(projectsDir, "myproj");
  mkdirSync(projDir, { recursive: true });
  initGitRepo(projDir);

  writeFileSync(join(projDir, "lock1.txt"), "hello");
  writeFileSync(join(projDir, "lock2.txt"), "world");
  runSync("git", ["add", "."], { cwd: projDir });
  runSync("git", ["commit", "-m", "init"], { cwd: projDir });
  runSync("git", ["push", "-u", "origin", "main"], { cwd: projDir });

  const projSettingsDir = join(stateDir, "projects");
  mkdirSync(projSettingsDir, { recursive: true });
  writeFileSync(
    join(projSettingsDir, "myproj.json"),
    JSON.stringify({
      installs: ["node_modules"],
      lockfiles: ["lock1.txt", "lock2.txt"],
    }),
  );

  const r1 = await runGuild(["project", "installs", "myproj"], {
    env: { GUILD_PROJECTS_DIR: projectsDir, GUILD_STATE: stateDir },
  });
  assert.equal(r1.code, 0);
  const out1 = r1.stdout.trim();
  assert.match(out1, /^[0-9a-f]{16} missing$/);

  const r2 = await runGuild(["project", "installs", "myproj"], {
    env: { GUILD_PROJECTS_DIR: projectsDir, GUILD_STATE: stateDir },
  });
  assert.equal(r2.code, 0);
  assert.equal(r2.stdout.trim(), out1);

  writeFileSync(join(projDir, "lock1.txt"), "changed-in-working-tree");
  const r3 = await runGuild(["project", "installs", "myproj"], {
    env: { GUILD_PROJECTS_DIR: projectsDir, GUILD_STATE: stateDir },
  });
  assert.equal(r3.code, 0);
  assert.equal(r3.stdout.trim(), out1);

  runSync("git", ["add", "."], { cwd: projDir });
  runSync("git", ["commit", "-m", "update lock1"], { cwd: projDir });
  runSync("git", ["push", "origin", "main"], { cwd: projDir });

  const r4 = await runGuild(["project", "installs", "myproj"], {
    env: { GUILD_PROJECTS_DIR: projectsDir, GUILD_STATE: stateDir },
  });
  assert.equal(r4.code, 0);
  const out4 = r4.stdout.trim();
  assert.match(out4, /^[0-9a-f]{16} missing$/);
  assert.notEqual(out4, out1);
});

test("with .complete planted the line says built, without it missing", async () => {
  const projectsDir = tempDir("projects-");
  const stateDir = tempDir("state-");
  const projDir = join(projectsDir, "myproj");
  mkdirSync(projDir, { recursive: true });
  initGitRepo(projDir);

  writeFileSync(join(projDir, "package-lock.json"), "{}");
  runSync("git", ["add", "."], { cwd: projDir });
  runSync("git", ["commit", "-m", "init"], { cwd: projDir });
  runSync("git", ["push", "-u", "origin", "main"], { cwd: projDir });

  const projSettingsDir = join(stateDir, "projects");
  mkdirSync(projSettingsDir, { recursive: true });
  writeFileSync(
    join(projSettingsDir, "myproj.json"),
    JSON.stringify({
      installs: ["node_modules"],
      lockfiles: ["package-lock.json"],
    }),
  );

  const r1 = await runGuild(["project", "installs", "myproj"], {
    env: { GUILD_PROJECTS_DIR: projectsDir, GUILD_STATE: stateDir },
  });
  assert.equal(r1.code, 0);
  assert.match(r1.stdout.trim(), /^[0-9a-f]{16} missing$/);
  const hash = r1.stdout.trim().split(" ")[0];

  const installDir = join(stateDir, "installs", "myproj", hash);
  mkdirSync(installDir, { recursive: true });
  writeFileSync(join(installDir, ".complete"), "");

  const r2 = await runGuild(["project", "installs", "myproj"], {
    env: { GUILD_PROJECTS_DIR: projectsDir, GUILD_STATE: stateDir },
  });
  assert.equal(r2.code, 0);
  assert.equal(r2.stdout.trim(), `${hash} built`);
});

test("a missing lockfile on origin/main exits 1 naming the file", async () => {
  const projectsDir = tempDir("projects-");
  const stateDir = tempDir("state-");
  const projDir = join(projectsDir, "myproj");
  mkdirSync(projDir, { recursive: true });
  initGitRepo(projDir);

  writeFileSync(join(projDir, "exists.txt"), "ok");
  runSync("git", ["add", "."], { cwd: projDir });
  runSync("git", ["commit", "-m", "init"], { cwd: projDir });
  runSync("git", ["push", "-u", "origin", "main"], { cwd: projDir });

  const projSettingsDir = join(stateDir, "projects");
  mkdirSync(projSettingsDir, { recursive: true });
  writeFileSync(
    join(projSettingsDir, "myproj.json"),
    JSON.stringify({
      installs: ["node_modules"],
      lockfiles: ["exists.txt", "missing-lock.txt"],
    }),
  );

  const r = await runGuild(["project", "installs", "myproj"], {
    env: { GUILD_PROJECTS_DIR: projectsDir, GUILD_STATE: stateDir },
  });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /missing-lock\.txt/);
});

test("bad installs or lockfiles values exit 1 naming the key", async () => {
  const projectsDir = tempDir("projects-");
  const stateDir = tempDir("state-");
  const projDir = join(projectsDir, "myproj");
  mkdirSync(projDir, { recursive: true });
  initGitRepo(projDir);

  const projSettingsDir = join(stateDir, "projects");
  mkdirSync(projSettingsDir, { recursive: true });

  writeFileSync(
    join(projSettingsDir, "myproj.json"),
    JSON.stringify({
      installs: ["../escape"],
      lockfiles: ["foo.txt"],
    }),
  );

  const r1 = await runGuild(["project", "installs", "myproj"], {
    env: { GUILD_PROJECTS_DIR: projectsDir, GUILD_STATE: stateDir },
  });
  assert.equal(r1.code, 1);
  assert.match(r1.stderr, /bad installs/);

  writeFileSync(
    join(projSettingsDir, "myproj.json"),
    JSON.stringify({
      installs: ["node_modules"],
      lockfiles: "/abs/path",
    }),
  );

  const r2 = await runGuild(["project", "installs", "myproj"], {
    env: { GUILD_PROJECTS_DIR: projectsDir, GUILD_STATE: stateDir },
  });
  assert.equal(r2.code, 1);
  assert.match(r2.stderr, /bad lockfiles/);
});

test("non-empty installs with lockfiles missing or empty exits 1 naming lockfiles", async () => {
  const projectsDir = tempDir("projects-");
  const stateDir = tempDir("state-");
  const projDir = join(projectsDir, "myproj");
  mkdirSync(projDir, { recursive: true });
  initGitRepo(projDir);

  const projSettingsDir = join(stateDir, "projects");
  mkdirSync(projSettingsDir, { recursive: true });

  writeFileSync(
    join(projSettingsDir, "myproj.json"),
    JSON.stringify({
      installs: ["node_modules"],
    }),
  );

  const r1 = await runGuild(["project", "installs", "myproj"], {
    env: { GUILD_PROJECTS_DIR: projectsDir, GUILD_STATE: stateDir },
  });
  assert.equal(r1.code, 1);
  assert.match(r1.stderr, /bad lockfiles/);

  writeFileSync(
    join(projSettingsDir, "myproj.json"),
    JSON.stringify({
      installs: ["node_modules"],
      lockfiles: [],
    }),
  );

  const r2 = await runGuild(["project", "installs", "myproj"], {
    env: { GUILD_PROJECTS_DIR: projectsDir, GUILD_STATE: stateDir },
  });
  assert.equal(r2.code, 1);
  assert.match(r2.stderr, /bad lockfiles/);
});

test("a lockfile path that is a directory at origin/main exits 1 naming it", async () => {
  const projectsDir = tempDir("projects-");
  const stateDir = tempDir("state-");
  const projDir = join(projectsDir, "myproj");
  mkdirSync(projDir, { recursive: true });
  initGitRepo(projDir);

  const subDir = join(projDir, "somedir");
  mkdirSync(subDir, { recursive: true });
  writeFileSync(join(subDir, "inner.txt"), "hello");
  runSync("git", ["add", "."], { cwd: projDir });
  runSync("git", ["commit", "-m", "add somedir"], { cwd: projDir });
  runSync("git", ["push", "-u", "origin", "main"], { cwd: projDir });

  const projSettingsDir = join(stateDir, "projects");
  mkdirSync(projSettingsDir, { recursive: true });
  writeFileSync(
    join(projSettingsDir, "myproj.json"),
    JSON.stringify({
      installs: ["node_modules"],
      lockfiles: ["somedir"],
    }),
  );

  const r = await runGuild(["project", "installs", "myproj"], {
    env: { GUILD_PROJECTS_DIR: projectsDir, GUILD_STATE: stateDir },
  });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /somedir/);
  assert.match(r.stderr, /not a file/);
});
