import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, runGuild, tempDir } from "../harness.ts";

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

test("guild gate boxes through bwrap, masks opencode dirs, and strips ANTHROPIC_API_KEY", async () => {
  if (process.platform !== "linux") return;
  const home = tempDir("seam-home-");
  const ocConfig = join(home, ".config", "opencode");
  const ocShare = join(home, ".local", "share", "opencode");
  mkdirSync(ocConfig, { recursive: true });
  mkdirSync(ocShare, { recursive: true });

  const bwrapDir = tempDir("seam-bwrap-");
  const outFile = join(bwrapDir, "bwrap.out");
  const bwrap = fakeBwrap(bwrapDir, outFile);

  const repo = tempDir("seam-repo-");
  writeFileSync(join(repo, "verify"), "#!/bin/sh\nexit 0\n");
  chmodSync(join(repo, "verify"), 0o755);
  const records = tempDir("seam-records-");
  await runGuild(["gate", repo, records], {
    env: {
      HOME: home,
      GUILD_BWRAP: bwrap,
      ANTHROPIC_API_KEY: "sk-ant-secret-123",
    },
  });

  const captured = readFileSync(outFile, "utf8");
  assert.ok(captured.includes(`--tmpfs ${ocConfig}`), `expected --tmpfs ${ocConfig} in ${captured}`);
  assert.ok(captured.includes(`--tmpfs ${ocShare}`), `expected --tmpfs ${ocShare} in ${captured}`);
  assert.ok(!captured.includes("ANTHROPIC_API_KEY="), "Gate must never receive ANTHROPIC_API_KEY");
});
