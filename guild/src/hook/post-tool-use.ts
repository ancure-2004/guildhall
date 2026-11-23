// PostToolUse lint Rail: lint each file the Worker just wrote with the
// Project's own lint command and save only terse file:line findings for the
// Worker's conversation; `post-invocation` hands them to the model before its
// next call (ticket 15: agy drops anything PostToolUse answers). Answers `{}`.
// The lint command lives in the Project at `checks/lint.json` (a Check, so
// only Check-maker Tickets may change it):
//   { "command": ["npx", "eslint", "--format", "unix", "{file}"] }
// argv, no shell; `{file}` becomes the file's path relative to the Project
// root, and the command runs there. Exit 0 = clean. Any other exit = findings
// on stdout/stderr, one per line, ideally `file:line: message`.
// No `checks/lint.json` means the Project has no per-edit lint: no output.
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, relative, resolve, sep } from "node:path";
import { NO_PROJECT_DIR, projectRoot } from "./allowed-files.ts";
import { asObject, readJson } from "../json.ts";
import type { HookInput } from "./input.ts";
import { saveLintNotes } from "./lint-notes.ts";
import type { HookOutput } from "./index.ts";
import { writeTargets } from "./tool-call.ts";

export const LINT_CONFIG = "checks/lint.json";
/** Under agy's default 30 s hook timeout. */
const LINT_TIMEOUT_MS = 20_000;

export function postToolUse(input: HookInput): HookOutput {
  if (!input.toolCall) return {};
  const targets = writeTargets(input.toolCall);
  if (targets === "none" || targets.length === 0) return {};
  const root = projectRoot(input.projectDir);
  if (!root) {
    console.error(`guild hook post-tool-use: ${NO_PROJECT_DIR}; nothing was linted`);
    return {};
  }
  const command = readLintCommand(root);
  if (!command) return {};
  const conversation = input.conversationId;
  if (!conversation) {
    console.error("guild hook post-tool-use: the hook input has no conversationId, so findings can't reach the Worker; nothing was linted");
    return {};
  }
  for (const target of targets) {
    const abs = resolve(root, target);
    const rel = relative(root, abs);
    if (rel.startsWith("..")) continue; // outside the Project
    const file = rel.split(sep).join("/");
    // A deleted file has nothing left to fix: drop its old findings.
    saveLintNotes(conversation, file, existsSync(abs) ? lint(command, root, file) : []);
  }
  return {};
}

function readLintCommand(root: string): string[] | undefined {
  const path = join(root, LINT_CONFIG);
  if (!existsSync(path)) return undefined;
  const command = asObject(readJson(path))?.command;
  if (!Array.isArray(command) || command.length === 0 || !command.every((a): a is string => typeof a === "string")) {
    throw new Error(`${LINT_CONFIG}: "command" must be a non-empty array of strings`);
  }
  return command;
}

/** Lint one file; returns its findings, one short line each, paths relative to the Project. */
function lint(command: string[], root: string, file: string): string[] {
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
