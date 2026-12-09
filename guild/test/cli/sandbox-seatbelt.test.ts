/**
 * Seam tests for macOS Seatbelt sandbox backend and platform dispatch in `sandbox.ts`.
 * Drives `guild project check` with `GUILD_BOX_PLATFORM=darwin` and a stub `GUILD_SANDBOX_EXEC` logger,
 * and verifies `GUILD_BOX_PLATFORM=linux` still invokes `GUILD_BWRAP`.
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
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

/** Creates an executable stub script that logs its argv (one arg per line) to `logFile` and exits 0. */
function makeStubBinary(dir: string, name: string, logFile: string): string {
  const bin = join(dir, name);
  writeFileSync(
    bin,
    `#!/usr/bin/env bash\nfor a in "$@"; do printf '%s\\n' "$a" >> "${logFile}"; done\nprintf -- '---\\n' >> "${logFile}"\nexit 0\n`,
  );
  chmodSync(bin, 0o755);
  return bin;
}

test("GUILD_BOX_PLATFORM=darwin dispatches to GUILD_SANDBOX_EXEC with -p, -D params, and deny rules", async () => {
  const root = tempDir("seatbelt-darwin-");
  const projectsDir = join(root, "projects");
  const boxHome = join(root, "home");
  const stubDir = join(root, "bin");
  mkdirSync(projectsDir, { recursive: true });
  mkdirSync(boxHome, { recursive: true });
  mkdirSync(stubDir, { recursive: true });

  makeProject(projectsDir, "myproj");
  const seatbeltLog = join(root, "seatbelt.log");
  const bwrapLog = join(root, "bwrap.log");
  const stubSeatbelt = makeStubBinary(stubDir, "sandbox-exec", seatbeltLog);
  const stubBwrap = makeStubBinary(stubDir, "bwrap", bwrapLog);

  const r = await runGuild(["project", "check", "myproj"], {
    env: {
      GUILD_PROJECTS_DIR: projectsDir,
      GUILD_BOX_HOME: boxHome,
      GUILD_BOX_PLATFORM: "darwin",
      GUILD_SANDBOX_EXEC: stubSeatbelt,
      GUILD_BWRAP: stubBwrap,
    },
  });

  assert.equal(r.code, 0, `stderr: ${r.stderr}\nstdout: ${r.stdout}`);
  const logged = readFileSync(seatbeltLog, "utf8");
  assert.match(logged, /^-p$/m);
  assert.match(logged, /\(deny default\)/);
  assert.match(logged, /\(subpath \(param "WRITE_\d+"\)\)/);
  assert.match(logged, /\(subpath \(param "DENY_HOME_\d+"\)\)/);
  assert.match(logged, /\(subpath \(param "DENY_PRIV_\d+"\)\)/);
  assert.match(logged, /^-D$/m);
  assert.match(logged, /DENY_HOME_\d+=\/.+guild-home-/);
  assert.match(logged, new RegExp(`DENY_PRIV_\\d+=${join(realpathSync(boxHome), "backlog").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  const allowReadIdx = logged.indexOf("(allow file-read* file-map-executable");
  const allowWriteIdx = logged.indexOf("(allow file-read* file-write* file-map-executable");
  assert.ok(logged.indexOf('(subpath (param "DENY_HOME_') < allowReadIdx, "broad deny rules must precede allow rules");
  assert.ok(logged.indexOf('(subpath (param "DENY_PRIV_') < allowReadIdx, "broad deny rules must precede allow rules");
  assert.ok(logged.indexOf('(subpath (param "DENY_ENGINE_') > allowWriteIdx, "narrow engine deny rules must follow allow rules");
  assert.doesNotMatch(logged, /\(deny file-read\* file-write\* network-outbound/);
  assert.match(logged, /\/bin\/sh\n-c\ncd "\$1" && shift && exec "\$@"/);
});

test("GUILD_BOX_PLATFORM=linux dispatches to GUILD_BWRAP", async () => {
  const root = tempDir("seatbelt-linux-");
  const projectsDir = join(root, "projects");
  const boxHome = join(root, "home");
  const stubDir = join(root, "bin");
  mkdirSync(projectsDir, { recursive: true });
  mkdirSync(boxHome, { recursive: true });
  mkdirSync(stubDir, { recursive: true });

  makeProject(projectsDir, "myproj");
  const seatbeltLog = join(root, "seatbelt.log");
  const bwrapLog = join(root, "bwrap.log");
  const stubSeatbelt = makeStubBinary(stubDir, "sandbox-exec", seatbeltLog);
  const stubBwrap = makeStubBinary(stubDir, "bwrap", bwrapLog);

  const r = await runGuild(["project", "check", "myproj"], {
    env: {
      GUILD_PROJECTS_DIR: projectsDir,
      GUILD_BOX_HOME: boxHome,
      GUILD_BOX_PLATFORM: "linux",
      GUILD_SANDBOX_EXEC: stubSeatbelt,
      GUILD_BWRAP: stubBwrap,
    },
  });

  assert.equal(r.code, 0, `stderr: ${r.stderr}\nstdout: ${r.stdout}`);
  const logged = readFileSync(bwrapLog, "utf8");
  assert.match(logged, /^--unshare-pid$/m);
});
