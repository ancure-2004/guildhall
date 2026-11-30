/**
 * Seam test for IB.5: `guild project installs <name> --prune` keeps the last 2 install hashes.
 * Tests through the `guild` CLI with planted store folders:
 * - Keeps current + newest other completed store (by .complete mtime).
 * - Removes the rest and any corresponding build-<hash>/ folder.
 * - Prints each removed hash.
 * - Never removes a .building folder or a store whose .lock is held by a live process.
 * - Second prune prints `nothing to prune`.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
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

test("guild project installs <name> --prune removes older hashes and build clones, keeping current and newest other", async () => {
  const root = tempDir("guild-prune-test-");
  const stateDir = join(root, "state");
  const projectsDir = join(root, "projects");
  const projectDir = join(projectsDir, "herald");
  const installsDir = join(stateDir, "installs", "herald");

  mkdirSync(projectDir, { recursive: true });
  mkdirSync(join(stateDir, "projects"), { recursive: true });
  initGitRepo(projectDir);

  writeFileSync(join(projectDir, "package-lock.json"), '{"name":"herald","version":"1.0.0"}\n');
  runSync("git", ["add", "-A"], { cwd: projectDir });
  runSync("git", ["commit", "-m", "add lockfile"], { cwd: projectDir });
  runSync("git", ["push", "-u", "origin", "main"], { cwd: projectDir });

  const hashFile = join(stateDir, "projects", "herald.json");
  writeFileSync(hashFile, JSON.stringify({ installs: ["node_modules"], lockfiles: ["package-lock.json"] }));

  const currentResult = await runGuild(["project", "installs", "herald"], {
    env: { GUILD_PROJECTS_DIR: projectsDir, GUILD_STATE: stateDir },
  });
  assert.equal(currentResult.code, 0, currentResult.stderr);
  const currentHash = currentResult.stdout.split(" ")[0].trim();
  assert.ok(currentHash.length > 0);

  mkdirSync(join(installsDir, currentHash), { recursive: true });
  writeFileSync(join(installsDir, currentHash, ".complete"), "");
  writeFileSync(join(installsDir, currentHash, "build-path"), "/build/current\n");
  utimesSync(join(installsDir, currentHash, ".complete"), new Date(10000), new Date(10000));

  const old1 = "1111111111111111";
  mkdirSync(join(installsDir, old1), { recursive: true });
  writeFileSync(join(installsDir, old1, ".complete"), "");
  writeFileSync(join(installsDir, old1, "build-path"), `/build/${old1}\n`);
  mkdirSync(join(installsDir, `build-${old1}`), { recursive: true });
  utimesSync(join(installsDir, old1, ".complete"), new Date(30000), new Date(30000));

  const old2 = "2222222222222222";
  mkdirSync(join(installsDir, old2), { recursive: true });
  writeFileSync(join(installsDir, old2, ".complete"), "");
  writeFileSync(join(installsDir, old2, "build-path"), `/build/${old2}\n`);
  mkdirSync(join(installsDir, `build-${old2}`), { recursive: true });
  utimesSync(join(installsDir, old2, ".complete"), new Date(20000), new Date(20000));

  const old3 = "3333333333333333";
  mkdirSync(join(installsDir, old3), { recursive: true });
  writeFileSync(join(installsDir, old3, ".complete"), "");
  writeFileSync(join(installsDir, old3, "build-path"), `/build/${old3}\n`);
  mkdirSync(join(installsDir, `build-${old3}`), { recursive: true });
  utimesSync(join(installsDir, old3, ".complete"), new Date(15000), new Date(15000));

  const building = "4444444444444444.building";
  mkdirSync(join(installsDir, building), { recursive: true });

  const locked = "5555555555555555";
  mkdirSync(join(installsDir, locked), { recursive: true });
  writeFileSync(join(installsDir, locked, ".complete"), "");
  writeFileSync(join(installsDir, locked, "build-path"), `/build/${locked}\n`);
  writeFileSync(join(installsDir, `${locked}.lock`), `${process.pid}\n`);
  utimesSync(join(installsDir, locked, ".complete"), new Date(5000), new Date(5000));

  const pruneResult = await runGuild(["project", "installs", "herald", "--prune"], {
    env: { GUILD_PROJECTS_DIR: projectsDir, GUILD_STATE: stateDir },
  });
  assert.equal(pruneResult.code, 0, pruneResult.stderr);

  assert.match(pruneResult.stdout, new RegExp(old2));
  assert.match(pruneResult.stdout, new RegExp(old3));
  assert.doesNotMatch(pruneResult.stdout, new RegExp(old1));
  assert.doesNotMatch(pruneResult.stdout, new RegExp(currentHash));
  assert.doesNotMatch(pruneResult.stdout, new RegExp(locked));

  assert.ok(existsSync(join(installsDir, currentHash)), "current hash kept");
  assert.ok(existsSync(join(installsDir, old1)), "newest other completed hash kept");
  assert.ok(!existsSync(join(installsDir, old2)), "older completed hash 2 removed");
  assert.ok(!existsSync(join(installsDir, `build-${old2}`)), "build clone 2 removed");
  assert.ok(!existsSync(join(installsDir, old3)), "older completed hash 3 removed");
  assert.ok(!existsSync(join(installsDir, `build-${old3}`)), "build clone 3 removed");
  assert.ok(existsSync(join(installsDir, building)), ".building folder never removed");
  assert.ok(existsSync(join(installsDir, locked)), "locked store never removed");

  const secondPrune = await runGuild(["project", "installs", "herald", "--prune"], {
    env: { GUILD_PROJECTS_DIR: projectsDir, GUILD_STATE: stateDir },
  });
  assert.equal(secondPrune.code, 0, secondPrune.stderr);
  assert.equal(secondPrune.stdout.trim(), "nothing to prune");
});
