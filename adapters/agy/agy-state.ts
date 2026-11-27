/**
 * The throwaway agy state folder of one Worker (day-3 ticket 11; adapters/agy/FACTS.md [BW]): a copy of the parts of
 * ~/.gemini agy needs to start (config, and antigravity-cli's bin, settings.json and installation_id), bound writable
 * at ~/.gemini inside the box, so the project file --new-project writes lands in the copy. The old conversations stay
 * out. The Guild login files (login.ts) are copied the same way into the Worker's own login copy. This module is the one
 * writer of those copies (eslint.config.js FILE_OWNERS).
 */
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { LOGIN_SCOPE, LOGIN_TOKEN } from "./login.ts";

/** What agy needs from ~/.gemini: the config folder and these antigravity-cli entries. */
const CONFIG = "config";
const CLI_ENTRIES = ["bin", "settings.json", "installation_id"];

/** Copy what agy needs from the user's ~/.gemini into `dir` (laid out as ~/.gemini); a missing source is skipped. */
export function makeAgyState(userGemini: string, dir: string): void {
  mkdirSync(dir, { recursive: true });
  const config = join(userGemini, CONFIG);
  if (existsSync(config)) cpSync(config, join(dir, CONFIG), { recursive: true });
  for (const entry of CLI_ENTRIES) {
    const source = join(userGemini, "antigravity-cli", entry);
    if (!existsSync(source)) continue;
    mkdirSync(join(dir, "antigravity-cli"), { recursive: true });
    cpSync(source, join(dir, "antigravity-cli", entry), { recursive: true });
  }
}

/** Copy the Guild login files present in `login` (the token, and the scope file when there is one) into `dir`, at the same paths; nothing else of the login folder. */
export function makeLoginState(login: string, dir: string): void {
  for (const file of [LOGIN_TOKEN, LOGIN_SCOPE]) {
    if (!existsSync(join(login, file))) continue;
    mkdirSync(join(dir, file, ".."), { recursive: true });
    cpSync(join(login, file), join(dir, file));
  }
}

/** Delete the throwaway copy, with the project file --new-project wrote into it. */
export function removeAgyState(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}
