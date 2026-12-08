/**
 * PostInvocation (ticket 15): after a turn's tool calls finish and before the
 * model is called again, take the files PostToolUse noted for this
 * conversation, lint each again as it is now (a shell command may have fixed,
 * changed or deleted it since), and hand the Worker the current findings,
 * once, as one message. The turn budget's warning (ticket 08) joins that
 * message, once. Nothing noted, nothing left to fix, no warning: `{}`.
 */
import { NO_PROJECT_DIR, projectRoot } from "./allowed-files.ts";
import type { HookOutput } from "./index.ts";
import { messageToWorker, type HookInput } from "./input.ts";
import { capFindings, hookLintBox, lintCommandFromEnv, lintFile } from "./lint.ts";
import { takeLintNotes } from "./lint-notes.ts";
import { budgetDir, takeWarning } from "../config/turn-budget.ts";

export function postInvocation(input: HookInput): HookOutput {
  const dir = budgetDir();
  const warning = dir === undefined ? undefined : takeWarning(dir);
  const parts = [warning, lintMessage(input)].filter((p): p is string => p !== undefined);
  return parts.length === 0 ? {} : messageToWorker(parts.join("\n\n"));
}

/** The current lint findings for the files noted in this conversation, as the message to the Worker; undefined when there are none. */
function lintMessage(input: HookInput): string | undefined {
  if (!input.conversationId) return undefined;
  const files = takeLintNotes(input.conversationId);
  if (files.length === 0) return undefined;
  const root = projectRoot(input.projectDir);
  if (!root) {
    console.error(`guild hook post-invocation: ${NO_PROJECT_DIR}; noted files were not linted again, so nothing was delivered`);
    return undefined;
  }
  const command = lintCommandFromEnv();
  /** The Project dropped its lint since the edit. */
  if (!command) return undefined;
  const findings = files.flatMap((file) => lintFile(command, root, file, hookLintBox()));
  if (findings.length === 0) return undefined;
  return `lint findings in files you edited; fix them now:\n${capFindings(findings).join("\n")}`;
}
