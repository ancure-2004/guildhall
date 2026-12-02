/**
 * Guildhall's own ./verify (day-4 ticket 19), run against a cheap fixture repo: the real `verify` and
 * `scripts/test-shards.sh` beside stub typecheck and lint, so no `npm ci` is needed. Proves exit codes
 * 0, 1 and 2 and that it runs the runner and rail-* (the heavy) test files changed since VERIFY_BASE (and no others).
 */
import assert from "node:assert/strict";
import { chmodSync, cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, HOME_ROOT, runSync, tempDir } from "../harness.ts";

const PASS = 'import { test } from "node:test";\ntest("ok", () => {});\n';
const FAIL = 'import { test } from "node:test";\ntest("broken", () => { throw new Error("boom"); });\n';

/** A fixed author, so commits work in a Gate's Box, whose throwaway HOME has no git identity. */
const IDENTITY = { GIT_AUTHOR_NAME: "Fixture", GIT_AUTHOR_EMAIL: "fixture@example.invalid", GIT_COMMITTER_NAME: "Fixture", GIT_COMMITTER_EMAIL: "fixture@example.invalid" };

function git(dir: string, ...args: string[]): string {
  const r = runSync("git", args, { cwd: dir, encoding: "utf8", env: { ...process.env, ...IDENTITY } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

function write(dir: string, file: string, text: string): void {
  mkdirSync(join(dir, file, ".."), { recursive: true });
  writeFileSync(join(dir, file), text);
}

/** A fixture repo on main: the real verify and shard runner, stub typecheck and lint, an empty node_modules, one quick test and two passing heavy ones. */
function fixture(): { dir: string; base: string } {
  const dir = tempDir("home-verify-");
  git(dir, "init", "-q", "-b", "main");
  cpSync(join(HOME_ROOT, "verify"), join(dir, "verify"));
  chmodSync(join(dir, "verify"), 0o755);
  mkdirSync(join(dir, "scripts"));
  cpSync(join(HOME_ROOT, "scripts/test-shards.sh"), join(dir, "scripts/test-shards.sh"));
  const scripts = { typecheck: "true", lint: "true", "test:quick:files": "find guild/test -name '*.test.ts' ! -name 'runner*' ! -name 'rail-*'" };
  write(dir, "package.json", JSON.stringify({ name: "fixture", private: true, scripts }));
  mkdirSync(join(dir, "node_modules"));
  write(dir, ".gitignore", "node_modules\n");
  write(dir, "guild/test/quick.test.ts", PASS);
  write(dir, "guild/test/runner-a.test.ts", PASS);
  write(dir, "guild/test/rail-b.test.ts", PASS);
  git(dir, "add", ".");
  git(dir, "commit", "-qm", "base");
  return { dir, base: git(dir, "rev-parse", "HEAD") };
}

function verify(dir: string, env: Record<string, string> = {}) {
  const r = runSync(join(dir, "verify"), [], { cwd: dir, encoding: "utf8", env: { ...process.env, ...env } });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

test("a clean copy passes: exit 0, and no heavy file runs when none changed", () => {
  const { dir, base } = fixture();
  write(dir, "guild/test/runner-a.test.ts", FAIL);
  git(dir, "commit", "-qam", "break the base");
  const newBase = git(dir, "rev-parse", "HEAD");
  const r = verify(dir, { VERIFY_BASE: newBase });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /changed since \w+: none/);
  assert.match(r.out, /tests passed/);
  assert.notEqual(base, newBase);
});

test("a changed runner* or rail-* test file runs, and its failure is exit 1", () => {
  const { dir, base } = fixture();
  write(dir, "guild/test/runner-a.test.ts", FAIL);
  git(dir, "commit", "-qam", "change a runner test");
  const r = verify(dir, { VERIFY_BASE: base });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /guild\/test\/runner-a\.test\.ts/);
  assert.match(r.out, /tests FAILED/);
});

test("an uncommitted new rail-* test file runs too, and passes when it is clean", () => {
  const { dir, base } = fixture();
  write(dir, "guild/test/rail-new.test.ts", PASS);
  const r = verify(dir, { VERIFY_BASE: base });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /rail-new\.test\.ts/);
  write(dir, "guild/test/rail-new.test.ts", FAIL);
  assert.equal(verify(dir, { VERIFY_BASE: base }).code, 1);
});

test("a failing quick test, typecheck or lint is exit 1, each named", () => {
  const { dir, base } = fixture();
  write(dir, "guild/test/quick.test.ts", FAIL);
  assert.match(verify(dir, { VERIFY_BASE: base }).out, /tests FAILED/);
  write(dir, "guild/test/quick.test.ts", PASS);
  write(dir, "package.json", JSON.stringify({ scripts: { typecheck: "false", lint: "false", "test:quick:files": "true" } }));
  const r = verify(dir, { VERIFY_BASE: base });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /typecheck FAILED/);
  assert.match(r.out, /lint FAILED/);
});

test("without node_modules, or without a base, it could not run: exit 2 saying what to do", () => {
  const { dir, base } = fixture();
  assert.equal(verify(dir, { VERIFY_BASE: "0".repeat(40) }).code, 2);
  const noMain = fixture();
  git(noMain.dir, "branch", "-m", "other");
  assert.equal(verify(noMain.dir).code, 2);
  assert.equal(verify(dir, { VERIFY_BASE: base }).code, 0);
  runSync("rm", ["-rf", join(dir, "node_modules")]);
  const r = verify(dir, { VERIFY_BASE: base });
  assert.equal(r.code, 2);
  assert.match(r.out, /run \.\/setup/);
});

test("repo entrypoints and scripts are committed executable, so a fresh clone can run them", () => {
  for (const file of [
    "verify",
    "setup",
    "adapters/agy/worker.ts",
    "adapters/agy/cloud-worker.ts",
    "guild/bin/guild.ts",
  ]) {
    assert.match(git(HOME_ROOT, "ls-files", "-s", file), /^100755 /, file);
  }
});
