/**
 * Cloud Worker Box tests (adapters/agy/cloud-worker.ts; ticket C2-3; ADR 0008, ADR 0010).
 * Tests that cloud-worker starts agy inside bwrap with a throwaway ~/.gemini, Guild login token read-only,
 * cloud-cwd writable, secrets stripped, nothing of the Project bound, and throwaway copies cleaned up.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, runSync } from "../harness.ts";
import { fixture, runCloudWorker, type Fixture } from "../agy-cloud-fixture.ts";
import { bindAt, binds, bwrapArgs, envOf, fakeProgram, FAKE_BWRAP_BODY, TOKEN_PATH } from "../agy-worker-fixture.ts";

/** Set up ~/.gemini entries in fixture home so state copying can be verified. */
function populateGemini(f: Fixture): void {
  const gemini = join(f.home, ".gemini");
  mkdirSync(join(gemini, "config/projects"), { recursive: true });
  writeFileSync(join(gemini, "config/projects/keep.json"), "{}\n");
  mkdirSync(join(gemini, "antigravity-cli/bin"), { recursive: true });
  writeFileSync(join(gemini, "antigravity-cli/bin/helper"), "helper\n");
  writeFileSync(join(gemini, "antigravity-cli/settings.json"), "{}\n");
  writeFileSync(join(gemini, "antigravity-cli/installation_id"), "id\n");
  writeFileSync(join(gemini, "antigravity-cli/conversations.db"), "old conversations stay out\n");
}

/** Set up fake bwrap in fixture bin. */
function setupFakeBwrap(f: Fixture): void {
  fakeProgram(f.bin, "bwrap", FAKE_BWRAP_BODY);
  f.env.GUILD_BWRAP = join(f.bin, "bwrap");
}

test("cloud worker starts agy inside bwrap with throwaway gemini, login token, cloud-cwd, secrets stripped, and cleans copies", () => {
  const f = fixture({
    extra: {
      GH_TOKEN: "secret-token",
      GITHUB_TOKEN: "ghp_secret",
      AWS_SECRET_ACCESS_KEY: "aws_secret",
    },
  });
  populateGemini(f);
  setupFakeBwrap(f);
  runSync("git", ["push", "-q", "origin", "HEAD:refs/heads/guild/H-02"], { cwd: f.copy });

  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);

  const b = binds(f);
  const copy = join(dirname(f.attemptDir), "cloud-gemini");
  const cloudCwd = join(f.attemptDir, "cloud-cwd");
  assert.ok(b.some(([src, dst]) => src === copy && dst === join(f.home, ".gemini")), "throwaway copy is bound at ~/.gemini");
  assert.ok(b.some(([src, dst]) => src === cloudCwd && dst === cloudCwd), "cloud-cwd is bound writable");
  assert.equal(b.some(([src]) => src === f.copy || src.startsWith(`${f.copy}/`)), false, "nothing of the local copy is bound");
  assert.equal(b.some(([src]) => src === f.project.dir || src.startsWith(`${f.project.dir}/`)), false, "nothing of the Master's copy is bound");
  assert.equal(b.some(([src]) => src === join(f.home, ".gemini")), false, "the real ~/.gemini is not bound");

  const args = bwrapArgs(f);
  assert.deepEqual(args.slice(0, 9), ["--unshare-pid", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--tmpfs"], "PID namespace and read-only root come first");
  assert.equal(args[9], "/tmp");
  assert.ok(args.includes("--die-with-parent"), "bwrap has --die-with-parent");
  const hasRemoteProject = args.some((a) => a.includes("'--remote-agent'") && a.includes("'--project' 'herald-remote'"))
    || (args.includes("--remote-agent") && args.indexOf("--project") >= 0 && args[args.indexOf("--project") + 1] === "herald-remote");
  assert.ok(hasRemoteProject, "agy opens the Project's own remote project (GUILD_CLOUD_PROJECT), never a new one");
  assert.deepEqual(args.slice(args.indexOf("--chdir"), args.indexOf("--chdir") + 2), ["--chdir", cloudCwd], "--chdir points to cloud-cwd");

  const loginTokenSrc = join(f.attemptDir, "agy-login", TOKEN_PATH);
  const loginTokenDst = join(f.home, TOKEN_PATH);
  assert.ok(bindAt(args, "--ro-bind", loginTokenSrc, loginTokenDst) >= 0, "login token is bound read-only");

  const agyEnv = envOf(f, "agy");
  assert.equal(agyEnv.GH_TOKEN, undefined, "GH_TOKEN does not reach agy");
  assert.equal(agyEnv.GITHUB_TOKEN, undefined, "GITHUB_TOKEN does not reach agy");
  assert.equal(agyEnv.AWS_SECRET_ACCESS_KEY, undefined, "AWS_SECRET_ACCESS_KEY does not reach agy");
  assert.equal(agyEnv.AGY_CLI_FORCE_FILE_TOKEN_STORAGE, "1", "AGY_CLI_FORCE_FILE_TOKEN_STORAGE is set in agy env");

  const bwrapEnv = envOf(f, "bwrap");
  assert.equal(bwrapEnv.GH_TOKEN, undefined, "GH_TOKEN does not reach bwrap");

  assert.equal(existsSync(join(f.attemptDir, "gemini")), false, "throwaway gemini copy is deleted afterwards");
  assert.equal(existsSync(join(f.attemptDir, "agy-login")), false, "throwaway login copy is deleted afterwards");
});

test("without bwrap, cloud worker exits 1 with BWRAP_MISSING and runs nothing", () => {
  const f = fixture();
  const r = runCloudWorker(f, {
    ...f.env,
    GUILD_BWRAP: "",
    PATH: join(f.root, "no-such-dir"),
  });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /bwrap is not installed/);
  assert.equal(existsSync(join(f.record, "bwrap.args")), false, "bwrap does not run without bwrap");
  assert.equal(existsSync(join(f.record, "prompt.txt")), false, "agy does not run without bwrap");
});

test("login scope file is bound read-only when present in login dir and ~/.config/antigravity exists", () => {
  const f = fixture();
  setupFakeBwrap(f);
  const scopeRel = ".config/antigravity/credential-user-scope";
  mkdirSync(join(f.login, ".config/antigravity"), { recursive: true });
  writeFileSync(join(f.login, scopeRel), "scope-content\n");
  mkdirSync(join(f.home, ".config/antigravity"), { recursive: true });
  runSync("git", ["push", "-q", "origin", "HEAD:refs/heads/guild/H-02"], { cwd: f.copy });

  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);

  const args = bwrapArgs(f);
  const scopeSrc = join(f.attemptDir, "agy-login", scopeRel);
  const scopeDst = join(f.home, scopeRel);
  assert.ok(bindAt(args, "--ro-bind", scopeSrc, scopeDst) >= 0, "scope file is bound read-only");
});

test("throwaway copies are removed afterwards even if the session ends with failure", () => {
  const f = fixture({
    extra: {
      FAKE_SKIP_PUSH: "1",
      FAKE_EXIT_CODE: "0",
    },
  });
  populateGemini(f);
  setupFakeBwrap(f);

  const r = runCloudWorker(f);
  assert.equal(r.status, 1, "session fails because branch never reached origin");
  assert.equal(existsSync(join(f.attemptDir, "gemini")), false, "gemini copy is removed on failure");
  assert.equal(existsSync(join(f.attemptDir, "agy-login")), false, "login copy is removed on failure");
});
