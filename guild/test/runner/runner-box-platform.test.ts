/**
 * Seam tests for OS-neutral `boxBinary()` and `boxMissingMessage()` in Runner/Gate/project-check callers.
 * Drives `guild project check` with `GUILD_BOX_PLATFORM=darwin` and `GUILD_BOX_PLATFORM=linux`.
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, runSync, tempDir, test } from "../harness.ts";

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

/** Creates an executable stub script that logs its argv to `logFile` and exits 0. */
function makeStubBinary(dir: string, name: string, logFile: string): string {
  const bin = join(dir, name);
  writeFileSync(
    bin,
    `#!/usr/bin/env bash\nfor a in "$@"; do printf '%s\\n' "$a" >> "${logFile}"; done\nprintf -- '---\\n' >> "${logFile}"\nexit 0\n`,
  );
  chmodSync(bin, 0o755);
  return bin;
}

test("GUILD_BOX_PLATFORM=darwin with GUILD_SANDBOX_EXEC='' exits 1 with sandbox-exec is not available", async () => {
  const root = tempDir("box-darwin-missing-");
  const projectsDir = join(root, "projects");
  mkdirSync(projectsDir, { recursive: true });
  makeProject(projectsDir, "myproj");

  const r = await runGuild(["project", "check", "myproj"], {
    env: {
      GUILD_PROJECTS_DIR: projectsDir,
      GUILD_BOX_PLATFORM: "darwin",
      GUILD_SANDBOX_EXEC: "",
    },
  });

  assert.equal(r.code, 1);
  assert.match(r.stderr + r.stdout, /sandbox-exec is not available/);
});

test("GUILD_BOX_PLATFORM=darwin with stub GUILD_SANDBOX_EXEC runs setup and verify inside the box", async () => {
  const root = tempDir("box-darwin-run-");
  const projectsDir = join(root, "projects");
  const stubDir = join(root, "bin");
  mkdirSync(projectsDir, { recursive: true });
  mkdirSync(stubDir, { recursive: true });
  makeProject(projectsDir, "myproj");

  const logFile = join(root, "seatbelt.log");
  const stubSeatbelt = makeStubBinary(stubDir, "sandbox-exec", logFile);

  const r = await runGuild(["project", "check", "myproj"], {
    env: {
      GUILD_PROJECTS_DIR: projectsDir,
      GUILD_BOX_PLATFORM: "darwin",
      GUILD_SANDBOX_EXEC: stubSeatbelt,
    },
  });

  assert.equal(r.code, 0, `stderr: ${r.stderr}\nstdout: ${r.stdout}`);
  const logged = readFileSync(logFile, "utf8");
  assert.match(logged, /\/setup$/m);
  assert.match(logged, /\/verify$/m);
});

test("GUILD_BOX_PLATFORM=linux with GUILD_BWRAP='' exits 1 with bwrap is not installed", async () => {
  const root = tempDir("box-linux-missing-");
  const projectsDir = join(root, "projects");
  mkdirSync(projectsDir, { recursive: true });
  makeProject(projectsDir, "myproj");

  const r = await runGuild(["project", "check", "myproj"], {
    env: {
      GUILD_PROJECTS_DIR: projectsDir,
      GUILD_BOX_PLATFORM: "linux",
      GUILD_BWRAP: "/nonexistent/bwrap",
    },
  });

  assert.equal(r.code, 1);
  assert.match(r.stderr + r.stdout, /bwrap is not installed/);
});
