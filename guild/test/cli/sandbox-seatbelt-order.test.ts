/**
 * Seam test for macOS Seatbelt SBPL rule ordering and symlink canonicalization.
 * Verifies sensitive `(deny ...)` rules appear after all `(allow file-read* ...)` / `(allow file-write* ...)` rules,
 * and `HOME_FILES` / `ENGINE_HOME_DIRS` resolve symlinked parent directories even when target files do not exist.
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

test("SBPL emits sensitive deny rules after all allow rules and resolves symlinked HOME_FILES and ENGINE_HOME_DIRS", async () => {
  const root = tempDir("seatbelt-order-");
  const projectsDir = join(root, "projects");
  const realBoxHome = join(root, "real-box-home");
  const symlinkBoxHome = join(root, "link-box-home");
  const realUserHome = join(root, "real-user-home");
  const symlinkUserHome = join(root, "link-user-home");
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

  const invocations = logged
    .split(/\n---\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  assert.ok(invocations.length > 0, "expected at least one sandbox-exec invocation");
  for (const inv of invocations) {
    const denyIdx = inv.indexOf("(deny file-read* file-write*");
    const lastAllowReadIdx = inv.lastIndexOf("(allow file-read*");
    const lastAllowWriteIdx = inv.lastIndexOf("(allow file-write*");
    const lastAllowIdx = Math.max(lastAllowReadIdx, lastAllowWriteIdx);

    assert.ok(denyIdx !== -1, "expected (deny file-read* file-write* in profile");
    assert.ok(lastAllowIdx !== -1, "expected (allow file-read*/file-write* in profile");
    assert.ok(denyIdx > lastAllowIdx, "sensitive (deny ...) rules must appear after all (allow ...) rules");
  }

  const canonicalBoxHome = realpathSync(realBoxHome);
  const canonicalUserHome = realpathSync(realUserHome);

  const privFileParams = [...logged.matchAll(/^DENY_PRIV_FILE_\d+=(.+)$/gm)].map((m) => m[1]);
  assert.ok(privFileParams.length > 0, "expected DENY_PRIV_FILE params");
  for (const p of privFileParams) {
    assert.ok(p.startsWith(`${canonicalBoxHome}/`), `expected canonicalized HOME_FILES path, got: ${p}`);
  }

  const engineParams = [...logged.matchAll(/^DENY_ENGINE_\d+=(.+)$/gm)].map((m) => m[1]);
  assert.ok(engineParams.length > 0, "expected DENY_ENGINE params");
  for (const p of engineParams) {
    assert.ok(p.startsWith(`${canonicalUserHome}/`), `expected canonicalized ENGINE_HOME_DIRS path, got: ${p}`);
  }
});
