import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, runGuild, runSync, tempDir } from "../harness.ts";

/** Creates a minimal git-initialized Project with `setup` and `verify` scripts. */
function makeProject(projectsDir: string, name: string): string {
  const dir = join(projectsDir, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "setup"), "#!/usr/bin/env bash\nexit 0\n");
  writeFileSync(join(dir, "verify"), "#!/usr/bin/env bash\nexit 0\n");
  chmodSync(join(dir, "setup"), 0o755);
  chmodSync(join(dir, "verify"), 0o755);
  runSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
  runSync("git", ["config", "user.email", "test@example.com"], { cwd: dir });
  runSync("git", ["config", "user.name", "Test"], { cwd: dir });
  runSync("git", ["add", "."], { cwd: dir });
  runSync("git", ["commit", "-q", "-m", "init"], { cwd: dir });
  return dir;
}

/** A fake bwrap binary that logs its argv and env to `outFile` and exits 0. */
function fakeBwrap(dir: string, outFile: string): string {
  const bin = join(dir, "bwrap");
  writeFileSync(
    bin,
    `#!/bin/sh
printf 'ARGS:%s\n' "$*" > "${outFile}"
env >> "${outFile}"
exit 0
`,
  );
  chmodSync(bin, 0o755);
  return bin;
}

test("boxed project check masks opencode dirs and strips ANTHROPIC_API_KEY", async () => {
  if (process.platform !== "linux") return;
  const home = tempDir("seam-home-");
  const ocConfig = join(home, ".config", "opencode");
  const ocShare = join(home, ".local", "share", "opencode");
  mkdirSync(ocConfig, { recursive: true });
  mkdirSync(ocShare, { recursive: true });

  const root = tempDir("seam-root-");
  const projectsDir = join(root, "projects");
  mkdirSync(projectsDir, { recursive: true });
  makeProject(projectsDir, "myproj");

  const bwrapDir = tempDir("seam-bwrap-");
  const outFile = join(bwrapDir, "bwrap.out");
  const bwrap = fakeBwrap(bwrapDir, outFile);

  const r = await runGuild(["project", "check", "myproj"], {
    env: {
      HOME: home,
      GUILD_PROJECTS_DIR: projectsDir,
      GUILD_BOX_PLATFORM: "linux",
      GUILD_BWRAP: bwrap,
      ANTHROPIC_API_KEY: "sk-ant-secret-123",
    },
  });
  assert.equal(r.code, 0, r.stderr + r.stdout);

  const captured = readFileSync(outFile, "utf8");
  assert.ok(captured.includes(`--tmpfs ${home}`), `expected --tmpfs ${home} in ${captured}`);
  assert.ok(!captured.includes("ANTHROPIC_API_KEY="), "Gate/project check must never receive ANTHROPIC_API_KEY");
});
