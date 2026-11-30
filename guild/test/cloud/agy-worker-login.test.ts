/**
 * agy's file login inside the Box (day-4 ticket 17): a Worker and the Reviewer get a read-only copy of the Guild login
 * files, the switch is set, and a missing login refuses before any agy starts. A fake agy and bwrap (agy-worker-fixture.ts)
 * stand in for the real ones; the real Google login is the Chief's agy check.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir, test } from "../harness.ts";
import { agyArgs, bindAt, bwrapArgs, envOf, fakeProgram, fixture, LOGIN_AGY_BODY, runWorker, TOKEN_PATH } from "../agy-worker-fixture.ts";

const SCOPE_PATH = ".config/antigravity/credential-user-scope";

test("a Builder's token is a read-only copy bound after the writable ~/.gemini, and agy runs with the file switch and logs in", () => {
  const f = fixture();
  fakeProgram(f.bin, "agy", LOGIN_AGY_BODY);
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(existsSync(join(f.record, "agy.ok")), true, "agy logged in from the file");
  const args = bwrapArgs(f);
  const gemini = bindAt(args, "--bind", join(f.attemptDir, "gemini"), join(f.home, ".gemini"));
  const token = bindAt(args, "--ro-bind", join(f.attemptDir, "agy-login", TOKEN_PATH), join(f.home, TOKEN_PATH));
  assert.ok(gemini >= 0, "the throwaway ~/.gemini is bound writable");
  assert.ok(token > gemini, "the token is bound read-only after it, so it wins");
  assert.equal(envOf(f, "agy").AGY_CLI_FORCE_FILE_TOKEN_STORAGE, "1");
  assert.equal(envOf(f, "agy").GUILD_LOGIN_DIR, f.login);
});

test("the Worker's copy of the login holds only the token, and the Guild login folder itself is never bound", () => {
  const f = fixture();
  fakeProgram(f.bin, "agy", LOGIN_AGY_BODY);
  mkdirSync(join(f.login, ".gemini/config"), { recursive: true });
  writeFileSync(join(f.login, ".gemini/config/other.json"), "{}\n");
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(f.record, "login-listing.txt"), "utf8"), `./${TOKEN_PATH}\n`);
  assert.equal(
    bwrapArgs(f).some((a) => a.startsWith(f.login)),
    false,
    "nothing names the Guild login folder in the box",
  );
});

test("the scope file is copied and bound read-only when the login folder has it and ~/.config/antigravity exists", () => {
  const f = fixture();
  fakeProgram(f.bin, "agy", LOGIN_AGY_BODY);
  mkdirSync(join(f.login, ".config/antigravity"), { recursive: true });
  writeFileSync(join(f.login, SCOPE_PATH), "scope\n");
  mkdirSync(join(f.home, ".config/antigravity"), { recursive: true });
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const args = bwrapArgs(f);
  const scopeCopy = join(f.attemptDir, "agy-login", SCOPE_PATH);
  assert.ok(bindAt(args, "--ro-bind", scopeCopy, join(f.home, SCOPE_PATH)) >= 0, "the scope file is bound read-only");
  assert.match(readFileSync(join(f.record, "login-listing.txt"), "utf8"), new RegExp(`\\./${SCOPE_PATH.replace(/\./g, "\\.")}`));
});

test("the Reviewer logs in the same way, with its copy of the token read-only", () => {
  const f = fixture(1, { GUILD_ROLE: "reviewer", GUILD_MODEL: "gemini-4-hydrogen-medium" });
  const reviewDir = join(f.root, "runs", "H-02", "review-1");
  mkdirSync(join(reviewDir, "state"), { recursive: true });
  f.env.GUILD_REVIEW_DIR = reviewDir;
  f.env.GUILD_STATE = join(reviewDir, "state");
  f.env.GUILD_RECORDS = reviewDir;
  delete f.env.GUILD_PLAYBOOK;
  fakeProgram(f.bin, "agy", LOGIN_AGY_BODY);
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(existsSync(join(f.record, "agy.ok")), true, "the Reviewer logged in from the file");
  assert.equal(agyArgs(f)[3], "reviewer");
  assert.equal(existsSync(join(reviewDir, "agy-login")), false, "its copy is removed afterwards");
});

test("without the Guild login the Adapter refuses in one line with the login command, and starts no agy", () => {
  const f = fixture();
  fakeProgram(f.bin, "agy", LOGIN_AGY_BODY);
  rmSync(join(f.login, TOKEN_PATH));
  const r = runWorker(f);
  assert.equal(r.status, 75, r.stderr);
  assert.equal(r.stderr.trim().split("\n").length, 1, "one line");
  assert.ok(r.stderr.includes(`agy login is missing (${join(f.login, TOKEN_PATH)})`), r.stderr);
  assert.ok(r.stderr.includes(`HOME=${f.login} AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1 agy`), r.stderr);
  assert.equal(existsSync(join(f.record, "bwrap.args")), false, "the box does not start");
  assert.equal(existsSync(join(f.record, "agy.args")), false, "agy never starts");
  assert.equal(existsSync(join(f.attemptDir, "agy-login")), false, "no copy is left behind");
});

test("the desktop agy login folder is hidden from every Box, with no keep option", () => {
  const f = fixture();
  mkdirSync(join(f.home, ".config", "antigravity"), { recursive: true });
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const args = bwrapArgs(f);
  assert.ok(args.some((a, i) => a === "--tmpfs" && args[i + 1] === join(f.home, ".config", "antigravity")), "~/.config/antigravity is hidden");
});

test("a Guild login token that is a symlink is refused like a missing one, so its target is never copied or bound into the box", () => {
  const f = fixture();
  fakeProgram(f.bin, "agy", LOGIN_AGY_BODY);
  const secret = join(tempDir("login-secret-"), "id_key");
  writeFileSync(secret, "not a token\n");
  rmSync(join(f.login, TOKEN_PATH));
  symlinkSync(secret, join(f.login, TOKEN_PATH));
  const r = runWorker(f);
  assert.equal(r.status, 75, r.stderr);
  assert.ok(r.stderr.includes(`agy login is not a plain file (${join(f.login, TOKEN_PATH)})`), r.stderr);
  assert.equal(existsSync(join(f.record, "bwrap.args")), false, "the box does not start");
});
