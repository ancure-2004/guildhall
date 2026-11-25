/**
 * The Gate's "no switching checks off" step (ADR 0007; docs/tickets/day-3 ticket 05), run after the
 * scope and lint check and before the Project's ./verify. It refuses a branch that adds a lint
 * suppression or a skipped test, or changes lint config, unless the Ticket's Role is check-maker.
 * It judges only what the branch added since base (committed, staged, unstaged and untracked
 * files), so the same text on an unchanged or removed line passes. It writes no records.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { changedFiles } from "./gate.ts";

/**
 * Text a branch may not add outside a Check-maker Ticket, because it switches a check off: a lint
 * suppression or a skipped test. Each one is matched as a substring of an added line. Later tickets
 * extend this list; the reason names the file, the line and the pattern.
 */
export const SWITCH_OFF_PATTERNS = [
  "noqa",
  "type: ignore",
  "eslint-disable",
  "@ts-ignore",
  "@ts-expect-error",
  "pytest.skip",
  "pytest.mark.skip",
  "xfail",
  "it.skip",
  "test.skip",
  "describe.skip",
  ".only(",
];

/** The Role that may switch checks off: it is the one that writes the checks. */
const CHECK_MAKER = "check-maker";

/** Git output a diff or file list may fill: large, but bounded. */
const MAX_GIT_OUTPUT = 64 * 1024 * 1024;

/** A hunk header of a zero-context diff: the first added line's number in the checkout. */
const HUNK = /^@@ -\S+ \+(\d+)/;

/** A [tool.ruff] or [tool.ruff.*] table header, or an array-of-tables one, in TOML. */
const RUFF_HEADER = /^\s*\[\[?\s*tool\.ruff(\.[^\]]*)?\s*\]\]?\s*(#.*)?$/;

/** Any table header with bare keys, which ends the section before it. */
const TOML_HEADER = /^\s*\[\[?\s*[A-Za-z0-9_.-]+\s*\]\]?\s*(#.*)?$/;

/** An added line, by its number in the checkout and its text. */
type AddedLine = { line: number; text: string };

/** Git in `root` with literal pathspecs: stdout, or undefined when git fails. */
function git(root: string, args: string[]): string | undefined {
  const r = spawnSync("git", ["--literal-pathspecs", ...args], { cwd: root, encoding: "utf8", maxBuffer: MAX_GIT_OUTPUT });
  return r.status === 0 ? r.stdout : undefined;
}

/** A lint config file by its name, anywhere in the tree (ruff, eslint and the legacy eslintrc). */
function isLintConfig(file: string): boolean {
  const name = basename(file);
  return name === "ruff.toml" || name === ".ruff.toml" || name.startsWith("eslint.config.") || name.startsWith(".eslintrc");
}

/** The text of every [tool.ruff] section in a TOML file, each from its header to the next header. */
function ruffSections(toml: string): string {
  const kept: string[] = [];
  let inRuff = false;
  for (const line of toml.split("\n")) {
    if (TOML_HEADER.test(line)) inRuff = RUFF_HEADER.test(line);
    if (inRuff) kept.push(line);
  }
  return kept.join("\n");
}

/** A file's text as it is in the checkout: "" when absent, undefined when it exists but cannot be read. */
function currentText(path: string): string | undefined {
  if (!existsSync(path)) return "";
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

/** The lines a tracked file added since base, from a zero-context diff of that one file. Undefined when git fails. */
function addedInTracked(root: string, base: string, file: string): AddedLine[] | undefined {
  const diff = git(root, ["diff", "--no-ext-diff", "--no-textconv", "--no-color", "-U0", base, "--", file]);
  if (diff === undefined) return undefined;
  const added: AddedLine[] = [];
  let next: number | undefined;
  for (const text of diff.split("\n")) {
    const hunk = HUNK.exec(text);
    if (hunk) {
      next = Number(hunk[1]);
    } else if (next !== undefined && text.startsWith("+")) {
      added.push({ line: next, text: text.slice(1) });
      next += 1;
    }
  }
  return added;
}

/** Every line of an untracked file, numbered; a binary file has none to judge. Undefined when it cannot be read. */
function untrackedLines(root: string, file: string): AddedLine[] | undefined {
  const text = currentText(join(root, file));
  if (text === undefined) return undefined;
  if (text.includes("\0")) return [];
  return text.split("\n").map((t, i) => ({ line: i + 1, text: t }));
}

/** What the Worker must do about a changed lint config, naming the base so it can be restored. */
function undoConfig(base: string, file: string): string {
  return `checks can't be switched off outside a Check-maker Ticket: undo the change (git checkout ${base} -- ${file}, or delete a new file) and stop again`;
}

/** Why one changed file may not stay as it is, or undefined when it is fine. */
function fileFinding(root: string, base: string, file: string, untracked: boolean): string | undefined {
  if (isLintConfig(file)) return `the Gate refused: ${file} changes lint config; ${undoConfig(base, file)}`;
  if (basename(file) === "pyproject.toml") {
    const before = git(root, ["cat-file", "-p", `${base}:${file}`]) ?? "";
    const now = currentText(join(root, file));
    if (now === undefined) return `the Gate could not read ${file}; nothing passes`;
    if (ruffSections(before) !== ruffSections(now)) {
      return `the Gate refused: ${file} changes its [tool.ruff] section; ${undoConfig(base, file)}`;
    }
  }
  const added = untracked ? untrackedLines(root, file) : addedInTracked(root, base, file);
  if (added === undefined) return `the Gate could not read the lines ${file} adds; nothing passes`;
  for (const { line, text } of added) {
    const pattern = SWITCH_OFF_PATTERNS.find((p) => text.includes(p));
    if (pattern !== undefined) {
      return `the Gate refused: ${file}:${line} adds \`${pattern}\`; checks can't be switched off outside a Check-maker Ticket: fix the code instead and remove it`;
    }
  }
  return undefined;
}

/**
 * The reason a Worker's branch may not pass, naming the first file and line it switches a check
 * off in; undefined when nothing is switched off, or when the Role is check-maker.
 */
export function findSwitchedOffChecks(worktree: string, base: string, role: string): string | undefined {
  if (role === CHECK_MAKER) return undefined;
  const files = changedFiles(worktree, base);
  const untracked = git(worktree, ["ls-files", "--others", "--exclude-standard", "-z"]);
  if (files === undefined || untracked === undefined) {
    return `the Gate could not list what the branch changed since ${base}; nothing passes`;
  }
  const fresh = new Set(untracked.split("\0").filter((f) => f !== ""));
  for (const file of files) {
    const finding = fileFinding(worktree, base, file, fresh.has(file));
    if (finding !== undefined) return finding;
  }
  return undefined;
}
