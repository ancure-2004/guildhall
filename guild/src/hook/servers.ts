/**
 * The Project's server list (day-4 ticket 07): only the Verifier starts a Project's app, so the PreToolUse Rail
 * denies a shell command that starts one. The list lives in the Project at `checks/servers.json` (a Check, so only
 * Check-maker Tickets may change it):
 *   { "servers": ["uvicorn", "./start.sh", "npm run dev", "vite"] }
 * Matching: an entry is a shell word sequence. Words are split on whitespace and on the shell's separators
 * (`;`, `&`, `|`, `(`, `)`, quotes, backticks), and a command is denied when an entry's words appear in it in
 * a row (`npm run dev:api` does not match `npm run dev`; `bash ./start.sh` does match `./start.sh`). Not a
 * sandbox: a server started some other way is not named, and the Runner stops a Worker's leftover processes at exit.
 * No `checks/servers.json` means no denials. A malformed file throws, and the Rail denies shell commands (fail closed).
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { asObject, readJson } from "../json.ts";

export const SERVERS_CONFIG = "checks/servers.json";

/** Split a command, or a list entry, into its shell words. */
export function shellWords(text: string): string[] {
  return text.split(/[\s;&|()'"`]+/).filter((w) => w !== "");
}

/** The Project's server commands as word lists, or undefined when it has no list. Throws on a malformed file. */
export function readServers(root: string): string[][] | undefined {
  const path = join(root, SERVERS_CONFIG);
  if (!existsSync(path)) return undefined;
  let raw: unknown;
  try {
    raw = readJson(path);
  } catch {
    throw new Error(`${SERVERS_CONFIG} is not valid JSON`);
  }
  const servers = asObject(raw)?.servers;
  if (!Array.isArray(servers) || !servers.every((s): s is string => typeof s === "string" && shellWords(s).length > 0)) {
    throw new Error(`${SERVERS_CONFIG}: "servers" must be an array of non-empty strings`);
  }
  return servers.map(shellWords);
}

/** Whether `command` runs one of the `servers` (word sequences from readServers). */
export function startsServer(command: string, servers: string[][]): boolean {
  const words = shellWords(command);
  return servers.some((entry) => words.some((_, i) => entry.every((w, j) => words[i + j] === w)));
}
