/**
 * Live macOS Seatbelt (`sandbox-exec`) containment test.
 * Skipped on non-darwin hosts; runs on `macos-latest` in CI via `guild project check`.
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, runSync, tempDir, test } from "../harness.ts";

/** Creates a minimal git-initialized Project whose `./verify` tests writable copy/TMPDIR and 4 negative containment cases. */
function makeProject(
  projectsDir: string,
  name: string,
  opts: { homeFileSecret: string; outsideTarget: string; roTarget: string; symlinkSecret: string },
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
if cat "${opts.homeFileSecret}" >/dev/null 2>&1; then
  echo "ERROR: HOME_FILES secret was readable" >&2
  exit 1
fi
if touch "${opts.outsideTarget}" >/dev/null 2>&1; then
  echo "ERROR: write outside copy/TMPDIR succeeded" >&2
  exit 1
fi
if touch "${opts.roTarget}" >/dev/null 2>&1; then
  echo "ERROR: write to read-only mount succeeded" >&2
  exit 1
fi
if cat "${opts.symlinkSecret}" >/dev/null 2>&1; then
  echo "ERROR: denied file via symlink was readable" >&2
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

test("live sandbox-exec allows writes to copy + TMPDIR and blocks 4 negative containment cases", async (t) => {
  if (process.platform !== "darwin") {
    t.skip("darwin only");
    return;
  }
  const root = tempDir("macos-live-");
  const realHome = join(root, "real-home");
  const boxHome = join(realHome, "guildhall");
  const projectsDir = join(boxHome, "projects");
  const outsideDir = join(root, "outside");
  mkdirSync(projectsDir, { recursive: true });
  mkdirSync(realHome, { recursive: true });
  mkdirSync(boxHome, { recursive: true });
  mkdirSync(outsideDir, { recursive: true });

  const homeFileSecret = join(boxHome, ".env");
  writeFileSync(homeFileSecret, "SECRET_TOKEN=top-secret\n");
  const symlinkSecret = join(root, "symlink-to-secret");
  symlinkSync(homeFileSecret, symlinkSecret);

  makeProject(projectsDir, "myproj", {
    homeFileSecret,
    outsideTarget: join(outsideDir, "should-fail.txt"),
    roTarget: "/private/etc/guild-ro-test",
    symlinkSecret,
  });

  const r = await runGuild(["project", "check", "myproj"], {
    env: {
      HOME: realHome,
      GUILD_BOX_HOME: boxHome,
      GUILD_PROJECTS_DIR: projectsDir,
    },
  });

  assert.equal(r.code, 0, `stderr: ${r.stderr}\nstdout: ${r.stdout}`);
});
