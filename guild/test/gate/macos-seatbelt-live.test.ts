/**
 * Live macOS Seatbelt (`sandbox-exec`) containment test.
 * Skipped on non-darwin hosts; runs on `macos-latest` in CI via `guild project check`.
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, runSync, tempDir, test } from "../harness.ts";

/** Creates a minimal git-initialized Project whose `./verify` tests writable copy/TMPDIR and 4 negative containment cases. */
function makeProject(
  projectsDir: string,
  name: string,
  secretPath: string,
  homeEnvPath: string,
  outsidePath: string,
  roPath: string,
  symlinkToSecret: string,
): string {
  const dir = join(projectsDir, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "setup"), "#!/usr/bin/env bash\nexit 0\n");
  writeFileSync(
    join(dir, "verify"),
    `#!/usr/bin/env bash
set -euo pipefail
echo ok > ./copy-write-test.txt
echo ok > "$TMPDIR/tmpdir-write-test.txt"
if cat "${secretPath}" >/dev/null 2>&1; then
  echo "ERROR: secret in real HOME was readable" >&2
  exit 1
fi
if cat "${homeEnvPath}" >/dev/null 2>&1; then
  echo "ERROR: HOME_FILES .env was readable" >&2
  exit 1
fi
if (echo bad > "${outsidePath}") 2>/dev/null; then
  echo "ERROR: write outside copy/TMPDIR succeeded" >&2
  exit 1
fi
if (echo bad > "${roPath}") 2>/dev/null; then
  echo "ERROR: write to readOnlyBinds mount succeeded" >&2
  exit 1
fi
if cat "${symlinkToSecret}" >/dev/null 2>&1; then
  echo "ERROR: reading denied file via symlink succeeded" >&2
  exit 1
fi
exit 0
`,
  );
  chmodSync(join(dir, "setup"), 0o755);
  chmodSync(join(dir, "verify"), 0o755);
  runSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
  runSync("git", ["config", "user.email", "test@example.com"], { cwd: dir });
  runSync("git", ["config", "user.name", "Test"], { cwd: dir });
  runSync("git", ["add", "."], { cwd: dir });
  runSync("git", ["commit", "-q", "-m", "init"], { cwd: dir });
  return dir;
}

test("live sandbox-exec allows writes to copy + TMPDIR and blocks reading real HOME secret", async (t) => {
  if (process.platform !== "darwin") {
    t.skip("darwin only");
    return;
  }
  const root = tempDir("macos-live-");
  const projectsDir = join(root, "projects");
  const boxHome = join(root, "box-home");
  const realHome = join(root, "real-home");
  mkdirSync(projectsDir, { recursive: true });
  mkdirSync(boxHome, { recursive: true });
  mkdirSync(realHome, { recursive: true });

  const secretPath = join(realHome, "secret.txt");
  writeFileSync(secretPath, "top-secret\n");
  const homeEnvPath = join(boxHome, ".env");
  writeFileSync(homeEnvPath, "API_KEY=secret\n");
  const outsidePath = join(root, "outside-write.txt");
  const roPath = join(projectsDir, "ro-write.txt");
  const symlinkToSecret = join(projectsDir, "secret-link.txt");
  runSync("ln", ["-s", secretPath, symlinkToSecret]);

  makeProject(projectsDir, "myproj", secretPath, homeEnvPath, outsidePath, roPath, symlinkToSecret);

  const r = await runGuild(["project", "check", "myproj"], {
    env: {
      HOME: realHome,
      GUILD_BOX_HOME: boxHome,
      GUILD_PROJECTS_DIR: projectsDir,
    },
  });

  assert.equal(r.code, 0, `stderr: ${r.stderr}\nstdout: ${r.stdout}`);
});
