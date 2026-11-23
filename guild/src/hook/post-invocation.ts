/**
 * PostInvocation (ticket 15): after a turn's tool calls finish and before the
 * model is called again, take the files PostToolUse noted for this
 * conversation, lint each again as it is now (a shell command may have fixed,
 * changed or deleted it since), and hand the Worker the current findings,
 * once, as one message. Nothing noted, or nothing left to fix: `{}`.
 */
import { NO_PROJECT_DIR, projectRoot } from "./allowed-files.ts";
import type { HookOutput } from "./index.ts";
import { messageToWorker, type HookInput } from "./input.ts";
import { lintFile, readLintCommand } from "./lint.ts";
import { takeLintNotes } from "./lint-notes.ts";

/** Most findings lines handed over at once; the rest are counted. */
const MAX_LINES = 10;

export function postInvocation(input: HookInput): HookOutput {
  if (!input.conversationId) return {};
  const files = takeLintNotes(input.conversationId);
  if (files.length === 0) return {};
  const root = projectRoot(input.projectDir);
  if (!root) {
    console.error(`guild hook post-invocation: ${NO_PROJECT_DIR}; noted files were not linted again, so nothing was delivered`);
    return {};
  }
  const command = readLintCommand(root);
  /** The Project dropped its lint since the edit. */
  if (!command) return {};
  const findings = files.flatMap((file) => lintFile(command, root, file));
  if (findings.length === 0) return {};
  const shown = findings.slice(0, MAX_LINES);
  if (findings.length > MAX_LINES) shown.push(`...and ${findings.length - MAX_LINES} more`);
  return messageToWorker(`lint findings in files you edited; fix them now:\n${shown.join("\n")}`);
}
