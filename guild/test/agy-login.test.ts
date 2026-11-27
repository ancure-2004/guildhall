/** The agy login folder (day-4 ticket 17): what Guild copies into a Worker's throwaway folder, the login command, and the expired-login line. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, tempDir } from "./harness.ts";
import { loginCommand, loginExpired, loginFolder, LOGIN_TOKEN, LOGIN_SCOPE } from "../../adapters/agy/login.ts";
import { makeLoginState } from "../../adapters/agy/agy-state.ts";

test("the login folder is agy-login under the Home's state, and the login command is one line that sets the switch", () => {
  assert.equal(loginFolder("/state"), join("/state", "agy-login"));
  assert.equal(loginCommand("/state/agy-login"), "HOME=/state/agy-login AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1 agy");
  assert.equal(LOGIN_TOKEN, ".gemini/antigravity-cli/antigravity-oauth-token");
  assert.equal(LOGIN_SCOPE, ".config/antigravity/credential-user-scope");
});

test("a Worker's login copy holds only the token and the scope file, and only the ones present in the login folder", () => {
  const login = tempDir("login-src-");
  const dir = tempDir("login-copy-");
  mkdirSync(join(login, ".gemini/antigravity-cli"), { recursive: true });
  mkdirSync(join(login, ".gemini/config"), { recursive: true });
  writeFileSync(join(login, LOGIN_TOKEN), "token\n");
  writeFileSync(join(login, ".gemini/config/other.json"), "{}\n");
  makeLoginState(login, dir);
  assert.equal(readFileSync(join(dir, LOGIN_TOKEN), "utf8"), "token\n");
  assert.equal(existsSync(join(dir, LOGIN_SCOPE)), false, "no scope file is copied when the login folder has none");
  assert.equal(existsSync(join(dir, ".gemini/config/other.json")), false, "other files of the login folder stay out");
});

test("the scope file is copied when the login folder has it", () => {
  const login = tempDir("login-src-");
  const dir = tempDir("login-copy-");
  mkdirSync(join(login, ".gemini/antigravity-cli"), { recursive: true });
  mkdirSync(join(login, ".config/antigravity"), { recursive: true });
  writeFileSync(join(login, LOGIN_TOKEN), "token\n");
  writeFileSync(join(login, LOGIN_SCOPE), "scope\n");
  makeLoginState(login, dir);
  assert.equal(readFileSync(join(dir, LOGIN_SCOPE), "utf8"), "scope\n");
});

test("only agy's expired-login line counts, and only at the start of a line", () => {
  assert.equal(loginExpired("Waiting for authentication (timeout 60s)...\nerror: authentication failed or timed out\n"), true);
  assert.equal(loginExpired("some output\nWaiting for authentication (timeout 60s)...\n"), true);
  assert.equal(loginExpired("cat adapters/agy/login.ts shows: \"Waiting for authentication\" in a string\n"), false);
  assert.equal(loginExpired("fake agy output\n"), false);
});
