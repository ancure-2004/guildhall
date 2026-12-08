/**
 * The Project's own per-edit lint, shared by PostToolUse (lints each edited
 * file), PostInvocation (lints each noted file again before delivering) and the
 * Gate (lintChanged). The lint command lives in the Project at `checks/lint.json`
 * (a Check, so only Check-maker Tickets may change it):
 *   { "command": ["npx", "eslint", "--format", "unix", "{file}"] }
 * argv, no shell; `{file}` becomes the file's path relative to the Project
 * root, and the command runs there. Exit 0 = clean. Any other exit = findings
 * on stdout/stderr, one per line, ideally `file:line: message`.
 * The command is NEVER read from the Ticket's copy, which a Worker can change from
 * the shell (and linters load code from their config): the Runner reads
 * `checks/lint.json` at the Ticket's base commit (gate/base-config.ts) and passes it
 * as GUILD_LINT, one line of JSON. No GUILD_LINT means the Project has no per-edit
 * lint. The command runs inside the box (day-4 ticket 15): the caller says which
 * (LintBox): the Gate hands the box it lints in, a hook of a Worker is already inside
 * the Worker's box ("inside"), and any other caller gets a box of its own.
 */
import { existsSync } from "node:fs";
import { runSync } from "../runner/steps.ts";
import { join, sep } from "node:path";
import { errorMessage } from "../config/errors.ts";
import { boxBinary, boxMissingMessage, boxedCommand, type Bind } from "../sandbox/sandbox.ts";

export const LINT_CONFIG = "checks/lint.json";
/** The environment name the Runner passes the lint command in. */
export const LINT_ENV = "GUILD_LINT";
/** The most bytes of a lint config the Runner reads at the base commit. */
export const LINT_MAX_BYTES = 16 * 1024;
/** Under agy's default 30 s hook timeout. */
const LINT_TIMEOUT_MS = 20_000;

/** Parse a lint config's text (or GUILD_LINT). Throws with a one-line reason naming the file when it is not valid. */
export function parseLint(text: string): string[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new Error(`${LINT_CONFIG} is not valid JSON (${errorMessage(err).split("\n")[0]})`, { cause: err });
  }
  const command = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>).command : undefined;
  if (!Array.isArray(command) || command.length === 0 || !command.every((a): a is string => typeof a === "string")) {
    throw new Error(`${LINT_CONFIG}: "command" must be a non-empty array of strings`);
  }
  return command;
}

/** The lint command the Runner passed (GUILD_LINT, one line of JSON), or undefined when there is none or it is not valid (said on stderr). */
export function lintCommandFromEnv(): string[] | undefined {
  const text = process.env[LINT_ENV];
  if (text === undefined || text === "") return undefined;
  try {
    return parseLint(text);
  } catch (err) {
    console.error(`guild hook: ${LINT_ENV} is not valid (${errorMessage(err)}); nothing was linted`);
    return undefined;
  }
}

/** Where the lint command runs: `{ binds, home, cache }` is a box to start (the Gate's binds, a fresh throwaway home and the shared cache folder); "inside" is a box the caller is already in; undefined starts a box of its own around the Project folder. */
export type LintBox = { binds: Bind[]; home: string; cache: string } | "inside";

/** Where a hook's lint runs: "inside" the Worker's box when the Adapter said so (GUILD_IN_BOX, set by adapters/agy/worker.ts), else undefined (a box of its own). */
export function hookLintBox(): LintBox | undefined {
  return process.env.GUILD_IN_BOX === "1" ? "inside" : undefined;
}

/**
 * Lint one Project file (relative, `/`-separated) as it is now; returns its
 * findings, one short line each, paths relative to the Project. A file that
 * no longer exists has nothing left to fix: no findings.
 */
export function lintFile(command: string[], root: string, file: string, box?: LintBox): string[] {
  if (!existsSync(join(root, file))) return [];
  const argv = command.map((a) => a.replaceAll("{file}", file));
  const inBox = box === "inside";
  if (!inBox && boxBinary() === undefined) return [`${file}: lint could not run (${boxMissingMessage()})`];
  const run = inBox ? { file: argv[0] ?? "", args: argv.slice(1), env: process.env } : boxedCommand(argv, box?.binds ?? [{ source: root }], root, process.env, box === undefined ? { emptyHome: true } : { home: box.home, cache: box.cache });
  const r = runSync(run.file, run.args, { cwd: root, env: run.env, encoding: "utf8", timeout: LINT_TIMEOUT_MS });
  if (r.error) return [`${file}: lint could not run (${command[0]}: ${r.error.message})`];
  if (!inBox && r.status !== 0 && /^bwrap: execvp /m.test(r.stderr)) return [`${file}: lint could not run (${command[0]}: ${r.stderr.trim().split("\n")[0]})`];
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
