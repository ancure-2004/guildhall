/**
 * Seam test for SBPL rule ordering and symlink canonicalization in `sandbox-seatbelt.ts`.
 * Verifies sensitive `(deny ...)` rules appear after all `(allow ...)` subpath rules,
 * and that `HOME_FILES` and `ENGINE_HOME_DIRS` resolve symlinked parents even when nonexistent.
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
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

test("SBPL emits sensitive deny rules after all allow subpath rules and canonicalizes symlinked HOME_FILES and ENGINE_HOME_DIRS", async () => {
  const root = tempDir("seatbelt-order-");
  const projectsDir = join(root, "projects");
  const realBoxHome = join(root, "real-box-home");
  const symlinkBoxHome = join(root, "symlink-box-home");
  const realUserHome = join(root, "real-user-home");
  const symlinkUserHome = join(root, "symlink-user-home");
  const stubDir = join(root, "bin");

  mkdirSync(projectsDir, { recursive: true });
  mkdirSync(realBoxHome, { recursive: true });
  mkdirSync(realUserHome, { recursive: true });
  mkdirSync(stubDir, { recursive: true });
  symlinkSync(realBoxHome, symlinkBoxHome);
  symlinkSync(realUserHome, symlinkUserHome);

  makeProject(projectsDir, "myproj");
  const seatbeltLog = join(root, "seatbelt.log");
  const stubSeatbelt = makeStubBinary(stubDir, "sandbox-exec", seatbeltLog);

  const r = await runGuild(["project", "check", "myproj"], {
    env: {
      HOME: symlinkUserHome,
      GUILD_PROJECTS_DIR: projectsDir,
      GUILD_BOX_HOME: symlinkBoxHome,
      GUILD_BOX_PLATFORM: "darwin",
      GUILD_SANDBOX_EXEC: stubSeatbelt,
    },
  });

  assert.equal(r.code, 0, `stderr: ${r.stderr}\nstdout: ${r.stdout}`);
  const logged = readFileSync(seatbeltLog, "utf8");

  const denyIdx = logged.lastIndexOf("(deny file-read* file-write*");
  const allowReadIdx = logged.lastIndexOf("(allow file-read* file-map-executable");
  const allowWriteIdx = logged.lastIndexOf("(allow file-read* file-write* file-map-executable");
  assert.ok(denyIdx > -1, "expected (deny file-read* file-write* rule");
  assert.ok(allowReadIdx > -1, "expected (allow file-read* file-map-executable rule");
  assert.ok(allowWriteIdx > -1, "expected (allow file-read* file-write* file-map-executable rule");
  assert.ok(denyIdx > allowReadIdx, "sensitive deny rules must appear after allow file-read* rules");
  assert.ok(denyIdx > allowWriteIdx, "sensitive deny rules must appear after allow file-write* rules");

  const canonicalBoxHome = realpathSync(realBoxHome);
  const canonicalUserHome = realpathSync(realUserHome);
  assert.match(logged, new RegExp(`DENY_PRIV_FILE_\\d+=${join(canonicalBoxHome, ".env").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  assert.match(logged, new RegExp(`DENY_ENGINE_\\d+=${join(canonicalUserHome, ".docker").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
});
