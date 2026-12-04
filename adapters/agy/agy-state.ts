/**
 * The throwaway agy state folder of one Worker (day-3 ticket 11; adapters/agy/FACTS.md [BW]): a copy of the parts of
 * ~/.gemini agy needs to start (config, and antigravity-cli's bin, settings.json, installation_id and jetski_state.pbtxt, which records
 * the first-run welcome as done so an interactive Cloud Worker never shows it, FACTS [PR]), bound writable
 * at ~/.gemini inside the box, so the project file --new-project writes lands in the copy. The old conversations stay
 * out. The Guild login files (login.ts) are copied the same way into the Worker's own login copy. This module is the one
 * writer of those copies (eslint.config.js FILE_OWNERS).
 */
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MKTEMP_SHIM } from "../../guild/src/sandbox-seatbelt.ts";
import { LOGIN_SCOPE, LOGIN_TOKEN } from "./login.ts";

/** What agy needs from ~/.gemini: the config folder and these antigravity-cli entries. */
const CONFIG = "config";
const PLUGIN_DIR = "guildhall";
const CLI_ENTRIES = ["bin", "settings.json", "installation_id", "jetski_state.pbtxt"];

/** Copy what agy needs from the user's ~/.gemini into `dir` (laid out as ~/.gemini), stripping non-guildhall skills and plugins; a missing source is skipped. */
export function makeAgyState(userGemini: string, dir: string): void {
  mkdirSync(dir, { recursive: true });
  const config = join(userGemini, CONFIG);
  const destConfig = join(dir, CONFIG);
  if (existsSync(config)) cpSync(config, destConfig, { recursive: true });
  if (existsSync(destConfig)) {
    writeFileSync(join(destConfig, "skills.json"), '{"entries":[]}\n');
    rmSync(join(destConfig, "skills"), { recursive: true, force: true });
    const plugins = join(destConfig, "plugins");
    if (existsSync(plugins)) {
      for (const entry of readdirSync(plugins)) {
        if (entry !== PLUGIN_DIR) rmSync(join(plugins, entry), { recursive: true, force: true });
      }
    }
  }
  for (const entry of CLI_ENTRIES) {
    const source = join(userGemini, "antigravity-cli", entry);
    if (!existsSync(source)) continue;
    mkdirSync(join(dir, "antigravity-cli"), { recursive: true });
    cpSync(source, join(dir, "antigravity-cli", entry), { recursive: true });
  }
}

/** The folders of one Worker's throwaway copies under its records folder: the agy state, the login copy, and the macOS throwaway home. */
const COPIES = ["gemini", "agy-login", "home"];

/** Creates `<records>/home/tmp` and `<records>/home/bin/mktemp` for a macOS Seatbelt Worker's throwaway `HOME` and `TMPDIR`, returning `<records>/home`. */
export function makeThrowawayHome(records: string): string {
  const dir = join(records, "home");
  mkdirSync(join(dir, "tmp"), { recursive: true });
  mkdirSync(join(dir, "bin"), { recursive: true });
  const mktemp = join(dir, "bin", "mktemp");
  writeFileSync(mktemp, MKTEMP_SHIM);
  chmodSync(mktemp, 0o755);
  return dir;
}

/** Copy the Guild login files present in `login` (the token, and the scope file when there is one) into `loginCopy`, at the same paths; nothing else of the login folder, and never a symlink or other non-regular file (it would bind its target into the box). */
export function makeLoginState(login: string, loginCopy: string): void {
  for (const file of [LOGIN_TOKEN, LOGIN_SCOPE]) {
    const source = join(login, file);
    if (!existsSync(source) || !lstatSync(source).isFile()) continue;
    mkdirSync(join(loginCopy, file, ".."), { recursive: true });
    cpSync(source, join(loginCopy, file));
  }
}

/** Delete one Worker's throwaway copies under `records` (the agy state, with the project file --new-project wrote into it, and the login copy); the Runner calls it too, so a killed Adapter leaves no token behind for the Gate's boxes. */
export function removeAgyCopies(records: string): void {
  for (const copy of COPIES) rmSync(join(records, copy), { recursive: true, force: true });
}
