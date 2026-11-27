/**
 * agy's file login for Guild's Workers (day-4 ticket 17; adapters/agy/FACTS.md [FT]). The Master signs in once into the
 * Guild login folder (`<state>/agy-login`, laid out like a HOME) with the switch AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1; each
 * Worker and Reviewer gets a read-only copy of the login files (agy-state.ts), never the desktop keyring. The paths, the
 * login command and the expired-login line live here, so the Adapter (worker.ts), the Runner and the tests share them.
 */
import { existsSync, lstatSync } from "node:fs";
import { join } from "node:path";

/** The exit code of the Adapter when the Guild login is missing: no agy starts, and the Runner Blocks the Ticket (no Attempt left). */
export const LOGIN_MISSING_EXIT = 75;

/** The required login file, relative to the login folder (laid out like a HOME). */
export const LOGIN_TOKEN = ".gemini/antigravity-cli/antigravity-oauth-token";

/** The login file copied when the login folder has it, relative to the login folder. */
export const LOGIN_SCOPE = ".config/antigravity/credential-user-scope";

/** agy's line when it waits for a browser sign-in (no login, or an expired one); anchored, so a quote of it is never read. */
const WAITING = /^Waiting for authentication \(timeout \d+s\)\.\.\./m;

/** The Guild login folder for a Home state folder. */
export function loginFolder(stateDir: string): string {
  return join(stateDir, "agy-login");
}

/** The one-line command that signs the Guild login in (run once by the Master, interactively). */
export function loginCommand(folder: string): string {
  return `HOME=${folder} AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1 agy`;
}

/** One line: what is wrong with the Guild login, and the exact command that fixes it. */
export function loginLine(folder: string, problem: string): string {
  return `agy login ${problem} (${join(folder, LOGIN_TOKEN)}): sign in once with: ${loginCommand(folder)}`;
}

/** What is wrong with the Guild login token in `folder` ("is missing", or "is not a plain file" for a symlink or other non-regular file, never followed), or undefined when it is fine. */
export function tokenProblem(folder: string): string | undefined {
  const token = join(folder, LOGIN_TOKEN);
  if (!existsSync(token) && !isLink(token)) return "is missing";
  return lstatSync(token).isFile() ? undefined : "is not a plain file";
}

/** Whether `path` is a symlink (a dangling one too). */
function isLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

/** Whether a Worker's output shows agy waiting for a browser sign-in (the login is missing or expired). */
export function loginExpired(log: string): boolean {
  return WAITING.test(log);
}
