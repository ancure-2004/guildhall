import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, runSync, tempDir, test } from "../harness.ts";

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

test("boxEnv strips non-allowlisted secrets and preserves baseline, GUILD_*, VERIFY_*, FAKE_*, and safe npm_config_*", async () => {
  const home = tempDir("boxenv-home-");
  const projects = join(home, "projects");
  const cards = join(home, "cards");
  mkdirSync(projects, { recursive: true });
  mkdirSync(cards, { recursive: true });
  makeProject(projects, "demo");
  writeFileSync(join(cards, "demo.md"), "# demo\n");

  const envDump = join(home, "env-dump.txt");
  const stubBwrap = join(home, "stub-bwrap");
  writeFileSync(
    stubBwrap,
    `#!/usr/bin/env bash\nenv > "${envDump}"\nexit 0\n`,
  );
  chmodSync(stubBwrap, 0o755);

  const res = await runGuild(["project", "check", "demo"], {
    env: {
      GUILD_PROJECTS_DIR: projects,
      GUILD_BOX_HOME: home,
      GUILD_BOX_PLATFORM: "linux",
      GUILD_BWRAP: stubBwrap,
      GUILD_TEST_FLAG: "1",
      VERIFY_MODE: "1",
      FAKE_RECORD_DIR: "/tmp/rec",
      AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1",
      NPM_CONFIG_CACHE: "/tmp/npm",
      npm_config_registry: "https://registry.npmjs.org",
      npm_config_auth: "secret-auth",
      npm_config_token: "secret-token",
      DATABASE_URL: "postgres://user:pass@localhost/db",
      STRIPE_LIVE: "sk_live_123",
      SENTRY_DSN: "https://key@sentry.io/1",
      TWILIO_SID: "AC123",
    },
  });
  assert.equal(res.code, 0);

  const dumped = readFileSync(envDump, "utf8");
  assert.match(dumped, /^VERIFY_BASE=/m);
  assert.match(dumped, /^FAKE_RECORD_DIR=\/tmp\/rec$/m);
  assert.match(dumped, /^AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1$/m);
  assert.match(dumped, /^NPM_CONFIG_CACHE=\/tmp\/npm$/m);
  assert.match(dumped, /^npm_config_registry=https:\/\/registry\.npmjs\.org$/m);

  assert.doesNotMatch(dumped, /^npm_config_auth=/m);
  assert.doesNotMatch(dumped, /^npm_config_token=/m);
  assert.doesNotMatch(dumped, /^DATABASE_URL=/m);
  assert.doesNotMatch(dumped, /^STRIPE_LIVE=/m);
  assert.doesNotMatch(dumped, /^SENTRY_DSN=/m);
  assert.doesNotMatch(dumped, /^TWILIO_SID=/m);
});

test("executable returns false for directories on PATH", async () => {
  const home = tempDir("exec-dir-home-");
  const projects = join(home, "projects");
  const cards = join(home, "cards");
  mkdirSync(projects, { recursive: true });
  mkdirSync(cards, { recursive: true });
  makeProject(projects, "demo");
  writeFileSync(join(cards, "demo.md"), "# demo\n");

  const fakeBwrapDir = join(home, "bwrap-dir");
  mkdirSync(fakeBwrapDir, { recursive: true });
  chmodSync(fakeBwrapDir, 0o755);

  const res = await runGuild(["project", "check", "demo"], {
    env: {
      GUILD_PROJECTS_DIR: projects,
      GUILD_BOX_HOME: home,
      GUILD_BOX_PLATFORM: "linux",
      GUILD_BWRAP: fakeBwrapDir,
    },
  });
  assert.notEqual(res.code, 0);
  assert.match(`${String(res.stderr)}${String(res.stdout)}`, /bwrap is not installed/);
});
