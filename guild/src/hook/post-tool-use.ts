/**
 * PostToolUse lint Rail: lint each file the Worker just wrote with the
 * Project's own lint command (guild/src/hook/lint.ts) and note the files with
 * findings for the Worker's conversation; `post-invocation` lints them again
 * and hands the current findings to the model before its next call (ticket 15:
 * agy drops anything PostToolUse answers). Answers `{}`.
 * No `checks/lint.json` means the Project has no per-edit lint: no notes.
 */
import { relative, resolve, sep } from "node:path";
import { NO_PROJECT_DIR, projectRoot } from "./allowed-files.ts";
import type { HookInput } from "./input.ts";
import { hookLintBox, lintCommandFromEnv, lintFile } from "./lint.ts";
import { saveLintNotes } from "./lint-notes.ts";
import type { HookOutput } from "./index.ts";
import { writeTargets } from "./tool-call.ts";

export function postToolUse(input: HookInput): HookOutput {
  if (!input.toolCall) return {};
  const targets = writeTargets(input.toolCall);
  if (targets === "none" || targets.length === 0) return {};
  const root = projectRoot(input.projectDir);
  if (!root) {
    console.error(`guild hook post-tool-use: ${NO_PROJECT_DIR}; nothing was linted`);
    return {};
  }
  const command = lintCommandFromEnv();
  if (!command) return {};
  const conversation = input.conversationId;
  if (!conversation) {
    console.error("guild hook post-tool-use: the hook input has no conversationId, so findings can't reach the Worker; nothing was linted");
    return {};
  }
  for (const target of targets) {
    const rel = relative(root, resolve(root, target));
    /** Outside the Project. */
    if (rel.startsWith("..")) continue;
    const file = rel.split(sep).join("/");
    /** A clean or deleted file has nothing left to fix: its note is dropped. */
    saveLintNotes(conversation, file, lintFile(command, root, file, hookLintBox()));
  }
  return {};
}
