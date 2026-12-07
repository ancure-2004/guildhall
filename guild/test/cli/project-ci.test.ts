/**
 * Seam tests for `guild project ci <name> [--force]`.
 * Drives guild as a subprocess with a fixture Project and GUILD_PROJECTS_DIR.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, tempDir, test } from "../harness.ts";

function makeProject(projectsDir: string, name: string, opts: { setup?: boolean; verify?: boolean } = {}): string {
  const dir = join(projectsDir, name);
  mkdirSync(dir, { recursive: true });
  if (opts.setup !== false) writeFileSync(join(dir, "setup"), "#!/usr/bin/env bash\nexit 0\n");
  if (opts.verify !== false) writeFileSync(join(dir, "verify"), "#!/usr/bin/env bash\nexit 0\n");
  return dir;
}

test("guild project ci writes .github/workflows/ci.yml with safety defaults and ./setup + ./verify", async () => {
  const projectsDir = tempDir("projects-");
  const projDir = makeProject(projectsDir, "myproj");

  const r = await runGuild(["project", "ci", "myproj"], {
    env: { GUILD_PROJECTS_DIR: projectsDir },
  });

  assert.equal(r.code, 0, r.stderr);
  const ciPath = join(projDir, ".github", "workflows", "ci.yml");
  assert.equal(existsSync(ciPath), true);
  const content = readFileSync(ciPath, "utf8");
  assert.match(content, /permissions:\s*\n\s*contents:\s*read/);
  assert.match(content, /cancel-in-progress:\s*true/);
  assert.match(content, /push:\s*\n\s*branches:\s*\[main\]/);
  assert.doesNotMatch(content, /github\.event_name/);
  assert.match(content, /\.\/setup/);
  assert.match(content, /\.\/verify/);
});

test("guild project ci exits non-zero when <name> is missing or Project does not exist", async () => {
  const projectsDir = tempDir("projects-");

  const r1 = await runGuild(["project", "ci"], {
    env: { GUILD_PROJECTS_DIR: projectsDir },
  });
  assert.notEqual(r1.code, 0);

  const r2 = await runGuild(["project", "ci", "missing-proj"], {
    env: { GUILD_PROJECTS_DIR: projectsDir },
  });
  assert.notEqual(r2.code, 0);
});

test("guild project ci exits non-zero when ./setup or ./verify is missing", async () => {
  const projectsDir = tempDir("projects-");
  const noSetup = makeProject(projectsDir, "no-setup", { setup: false });
  const noVerify = makeProject(projectsDir, "no-verify", { verify: false });

  const r1 = await runGuild(["project", "ci", "no-setup"], {
    env: { GUILD_PROJECTS_DIR: projectsDir },
  });
  assert.notEqual(r1.code, 0);
  assert.equal(existsSync(join(noSetup, ".github", "workflows", "ci.yml")), false);

  const r2 = await runGuild(["project", "ci", "no-verify"], {
    env: { GUILD_PROJECTS_DIR: projectsDir },
  });
  assert.notEqual(r2.code, 0);
  assert.equal(existsSync(join(noVerify, ".github", "workflows", "ci.yml")), false);
});

test("guild project ci refuses to overwrite existing ci.yml unless --force is passed", async () => {
  const projectsDir = tempDir("projects-");
  const projDir = makeProject(projectsDir, "myproj");
  const wfDir = join(projDir, ".github", "workflows");
  mkdirSync(wfDir, { recursive: true });
  const ciPath = join(wfDir, "ci.yml");
  writeFileSync(ciPath, "# existing\n");

  const r1 = await runGuild(["project", "ci", "myproj"], {
    env: { GUILD_PROJECTS_DIR: projectsDir },
  });
  assert.notEqual(r1.code, 0);
  assert.equal(readFileSync(ciPath, "utf8"), "# existing\n");

  const r2 = await runGuild(["project", "ci", "myproj", "--force"], {
    env: { GUILD_PROJECTS_DIR: projectsDir },
  });
  assert.equal(r2.code, 0, r2.stderr);
  assert.notEqual(readFileSync(ciPath, "utf8"), "# existing\n");
  assert.match(readFileSync(ciPath, "utf8"), /\.\/verify/);
});
