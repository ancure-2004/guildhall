/**
 * Regression test: `guild project init` records 100755 executable mode in git index
 * for `setup` and `verify` even when `core.filemode=false`.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { runGuild, runSync, tempDir, test } from "../harness.ts";

test("guild project init sets 100755 git index mode on setup and verify when core.filemode=false", async () => {
  const home = tempDir("guild-home-");
  const rInit = await runGuild(["init", home, "--yes", "--adapter", "none", "--no-git"]);
  assert.equal(rInit.code, 0, rInit.stderr);

  const proj = join(home, "projects/demo");
  mkdirSync(proj, { recursive: true });
  runSync("git", ["-C", proj, "init", "-q"]);
  runSync("git", ["-C", proj, "config", "core.filemode", "false"]);

  const r = await runGuild(["project", "init", "demo", "--yes", "--no-check"], { cwd: home, env: { GUILD_HOME: home, GUILD_PROJECTS_DIR: join(home, "projects") } });
  assert.equal(r.code, 0, r.stderr);

  const ls = runSync("git", ["-C", proj, "ls-files", "--stage", "setup", "verify"], { encoding: "utf8" });
  assert.equal(ls.status, 0, ls.stderr);
  const lines = ls.stdout.trim().split("\n");
  assert.equal(lines.length, 2);
  for (const line of lines) {
    assert.match(line, /^100755 /, `expected 100755 mode: ${line}`);
  }
});
