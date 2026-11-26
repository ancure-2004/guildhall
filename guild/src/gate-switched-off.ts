/**
 * The Gate's "no switching checks off" step (ADR 0007; docs/tickets/day-3 ticket 05), run after the
 * scope and lint check and before the Project's ./verify. It refuses a branch that adds a lint
 * suppression or a skipped test in a code file, or changes lint config, unless the Ticket's Role is
 * check-maker. It judges only what the branch added since base (committed, staged, unstaged and
 * untracked files), so the same text on an unchanged or removed line passes, and prose that
 * mentions a suppression is never refused. It writes no records.
 */
import { lstatSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { changedFiles } from "./gate.ts";
import { gitSync } from "./git-safe.ts";
import { reachableWithoutLinks } from "./regular-file.ts";

/**
 * What a branch may not add outside a Check-maker Ticket, because it switches a check off: a lint
 * suppression or a skipped or focused test. Each entry is a word-bounded pattern run on added lines
 * of code files, and a short label the reason names (the reason says "adds `<label>`"). Later
 * tickets extend this list.
 */
export const SWITCH_OFF_PATTERNS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: "noqa", pattern: /\bnoqa\b/ },
  { label: "type: ignore", pattern: /\btype:\s*ignore\b/ },
  { label: "eslint-disable", pattern: /eslint-disable/ },
  { label: "@ts-ignore", pattern: /@ts-ignore/ },
  { label: "@ts-expect-error", pattern: /@ts-expect-error/ },
  { label: "pytest.skip", pattern: /\bpytest\.skip\b/ },
  { label: "pytest.mark.skip", pattern: /\bpytest\.mark\.skip\b/ },
  { label: "xfail", pattern: /\bxfail\b/ },
  { label: "it.skip", pattern: /\bit\.skip\b/ },
  { label: "test.skip", pattern: /\btest\.skip\b/ },
  { label: "describe.skip", pattern: /\bdescribe\.skip\b/ },
  { label: "it.only", pattern: /\bit\.only\b/ },
  { label: "test.only", pattern: /\btest\.only\b/ },
  { label: "describe.only", pattern: /\bdescribe\.only\b/ },
];

/** The code files whose added lines are judged: Python and JavaScript or TypeScript sources. Prose, markdown and data are not. */
const CODE_FILE = /\.(py|pyi|ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

/** The Role that may switch checks off: it is the one that writes the checks. */
const CHECK_MAKER = "check-maker";

/** Git output a diff or file list may fill: large, but bounded. */
const MAX_GIT_OUTPUT = 64 * 1024 * 1024;

/** A hunk header of a zero-context diff: the first added line's number in the checkout. */
const HUNK = /^@@ -\S+ \+(\d+)/;

/** A [tool.ruff] or [tool.ruff.*] table header, or an array-of-tables one, in TOML. */
const RUFF_HEADER = /^\s*\[\[?\s*tool\.ruff(\.[^\]]*)?\s*\]\]?\s*(#.*)?$/;

/** A [tool] table header, whose dotted keys may set ruff (ruff.line-length = ...). */
const TOOL_HEADER = /^\s*\[\s*tool\s*\]\s*(#.*)?$/;

/** Any table header with bare keys, which ends the section before it. */
const TOML_HEADER = /^\s*\[\[?\s*[A-Za-z0-9_.-]+\s*\]\]?\s*(#.*)?$/;

/** A root-level dotted key that sets ruff (tool.ruff.line-length = ...), before any table header. */
const ROOT_RUFF_KEY = /^\s*tool\.ruff\s*(\.|=)/;

/** A dotted key under [tool] that sets ruff (ruff.line-length = ...). */
const TOOL_RUFF_KEY = /^\s*ruff\s*(\.|=)/;

/** An added line, by its number in the checkout and its text. */
type AddedLine = { line: number; text: string };

/** Git in `root` with literal pathspecs: stdout, or undefined when git fails. */
function git(root: string, args: string[], trusted: string | undefined): string | undefined {
  const r = gitSync(root, trusted, ["--literal-pathspecs", ...args], MAX_GIT_OUTPUT);
  return r.status === 0 ? r.stdout : undefined;
}

/** A lint config file by its name, anywhere in the tree (ruff, eslint and the legacy eslintrc). */
function isLintConfig(file: string): boolean {
  const name = basename(file);
  return name === "ruff.toml" || name === ".ruff.toml" || name.startsWith("eslint.config.") || name.startsWith(".eslintrc");
}

/**
 * The lines of a pyproject.toml that set ruff: every line of each [tool.ruff] table (from its
 * header to the next), and the dotted ruff keys at the root and under [tool].
 */
function ruffSettings(toml: string): string {
  const kept: string[] = [];
  let section: "root" | "ruff" | "tool" | "other" = "root";
  for (const line of toml.split("\n")) {
    if (TOML_HEADER.test(line)) {
      section = RUFF_HEADER.test(line) ? "ruff" : TOOL_HEADER.test(line) ? "tool" : "other";
    }
    const dotted = (section === "root" && ROOT_RUFF_KEY.test(line)) || (section === "tool" && TOOL_RUFF_KEY.test(line));
    if (section === "ruff" || dotted) kept.push(line);
  }
  return kept.join("\n");
}

/** A file's text as it is in the checkout: "" when absent, undefined when it exists but cannot be read. */
function currentText(root: string, file: string): string | undefined {
  try {
    lstatSync(join(root, file));
  } catch {
    return "";
  }
  if (!reachableWithoutLinks(root, file, true)) return undefined;
  try {
    return readFileSync(join(root, file), "utf8");
  } catch {
    return undefined;
  }
}

/** The lines a tracked file added since base, from a zero-context diff of that one file. Undefined when git fails. */
function addedInTracked(root: string, base: string, file: string, trusted: string | undefined): AddedLine[] | undefined {
  const diff = git(root, ["diff", "--no-ext-diff", "--no-textconv", "--no-color", "-U0", base, "--", file], trusted);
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

/** Every line of an untracked file, numbered; a binary file has none to judge, and a symlink or other non-regular file is skipped (never read). Undefined when it cannot be read. */
function untrackedLines(root: string, file: string): AddedLine[] | undefined {
  if (!reachableWithoutLinks(root, file, true)) return [];
  const text = currentText(root, file);
  if (text === undefined) return undefined;
  if (text.includes("\0")) return [];
  return text.split("\n").map((t, i) => ({ line: i + 1, text: t }));
}

/** What the Worker must do about a changed lint config, naming the base so it can be restored. */
function undoConfig(base: string, file: string): string {
  return `checks can't be switched off outside a Check-maker Ticket: undo the change (git checkout ${base} -- ${file}, or delete a new file) and stop again`;
}

/** Why a pyproject.toml's ruff settings changed, or undefined when they did not (a dependency change passes). */
function ruffChange(root: string, base: string, file: string, trusted: string | undefined): string | undefined {
  const before = git(root, ["cat-file", "-p", `${base}:${file}`], trusted) ?? "";
  const now = currentText(root, file);
  if (now === undefined) return `the Gate could not read ${file}; nothing passes`;
  if (ruffSettings(before) === ruffSettings(now)) return undefined;
  return `the Gate refused: ${file} changes ruff settings; ${undoConfig(base, file)}`;
}

/** Why one changed file may not stay as it is, or undefined when it is fine. */
function fileFinding(root: string, base: string, file: string, untracked: boolean, trusted: string | undefined): string | undefined {
  if (isLintConfig(file)) return `the Gate refused: ${file} changes lint config; ${undoConfig(base, file)}`;
  if (basename(file) === "pyproject.toml") {
    const changed = ruffChange(root, base, file, trusted);
    if (changed !== undefined) return changed;
  }
  if (!CODE_FILE.test(file)) return undefined;
  const added = untracked ? untrackedLines(root, file) : addedInTracked(root, base, file, trusted);
  if (added === undefined) return `the Gate could not read the lines ${file} adds; nothing passes`;
  for (const { line, text } of added) {
    const hit = SWITCH_OFF_PATTERNS.find(({ pattern }) => pattern.test(text));
    if (hit !== undefined) {
      return `the Gate refused: ${file}:${line} adds \`${hit.label}\`; checks can't be switched off outside a Check-maker Ticket: fix the code instead and remove it`;
    }
  }
  return undefined;
}

/**
 * The reason a Worker's branch may not pass, naming the first file and line it switches a check
 * off in; undefined when nothing is switched off, or when the Role is check-maker.
 */
export function findSwitchedOffChecks(worktree: string, base: string, role: string, trusted?: string): string | undefined {
  if (role === CHECK_MAKER) return undefined;
  const files = changedFiles(worktree, base, trusted);
  const untracked = git(worktree, ["ls-files", "--others", "--exclude-standard", "-z"], trusted);
  if (files === undefined || untracked === undefined) {
    return `the Gate could not list what the branch changed since ${base}; nothing passes`;
  }
  const fresh = new Set(untracked.split("\0").filter((f) => f !== ""));
  for (const file of files) {
    const finding = fileFinding(worktree, base, file, fresh.has(file), trusted);
    if (finding !== undefined) return finding;
  }
  return undefined;
}
