/**
 * The Project's own per-edit lint, shared by PostToolUse (lints each edited
 * file) and PostInvocation (lints each noted file again before delivering).
 * The lint command lives in the Project at `checks/lint.json` (a Check, so
 * only Check-maker Tickets may change it):
 *   { "command": ["npx", "eslint", "--format", "unix", "{file}"] }
 * argv, no shell; `{file}` becomes the file's path relative to the Project
 * root, and the command runs there. Exit 0 = clean. Any other exit = findings
 * on stdout/stderr, one per line, ideally `file:line: message`.
 * No `checks/lint.json` means the Project has no per-edit lint.
 */
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, sep } from "node:path";
import { asObject, readJson } from "../json.ts";

export const LINT_CONFIG = "checks/lint.json";
/** Under agy's default 30 s hook timeout. */
const LINT_TIMEOUT_MS = 20_000;

/** The Project's lint command, or undefined when it has none. Throws on a malformed config. */
export function readLintCommand(root: string): string[] | undefined {
  const path = join(root, LINT_CONFIG);
  if (!existsSync(path)) return undefined;
  const command = asObject(readJson(path))?.command;
  if (!Array.isArray(command) || command.length === 0 || !command.every((a): a is string => typeof a === "string")) {
    throw new Error(`${LINT_CONFIG}: "command" must be a non-empty array of strings`);
  }
  return command;
}

/**
 * Lint one Project file (relative, `/`-separated) as it is now; returns its
 * findings, one short line each, paths relative to the Project. A file that
 * no longer exists has nothing left to fix: no findings.
 */
export function lintFile(command: string[], root: string, file: string): string[] {
  if (!existsSync(join(root, file))) return [];
  const [bin = "", ...args] = command.map((a) => a.replaceAll("{file}", file));
  const r = spawnSync(bin, args, { cwd: root, encoding: "utf8", timeout: LINT_TIMEOUT_MS });
  if (r.error) return [`${file}: lint could not run (${command[0]}: ${r.error.message})`];
  if (r.status === 0) return [];
  const lines = `${r.stdout}\n${r.stderr}`
    .split("\n")
    .map((l) => l.replaceAll(root + sep, "").trim())
    .filter((l) => l !== "");
  return lines.length > 0 ? lines : [`${file}: lint failed (exit ${r.status ?? r.signal}) with no findings printed`];
}

/** Most findings lines handed to a Worker at once; the rest are counted. */
const MAX_LINES = 10;

/** The first findings, with "...and N more" for the rest, so a message to the Worker stays short. */
export function capFindings(findings: string[]): string[] {
  if (findings.length <= MAX_LINES) return findings;
  return [...findings.slice(0, MAX_LINES), `...and ${findings.length - MAX_LINES} more`];
}
