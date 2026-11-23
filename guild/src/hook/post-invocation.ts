// PostInvocation (ticket 15): after a turn's tool calls finish and before the
// model is called again, hand the Worker the lint findings PostToolUse saved
// for its conversation, once, as one message; then they are gone.
// Nothing saved: `{}`.
import type { HookOutput } from "./index.ts";
import { messageToWorker, type HookInput } from "./input.ts";
import { takeLintNotes } from "./lint-notes.ts";

/** Most findings lines handed over at once; the rest are counted. */
const MAX_LINES = 10;

export function postInvocation(input: HookInput): HookOutput {
  if (!input.conversationId) return {};
  const findings = takeLintNotes(input.conversationId);
  if (findings.length === 0) return {};
  const shown = findings.slice(0, MAX_LINES);
  if (findings.length > MAX_LINES) shown.push(`...and ${findings.length - MAX_LINES} more`);
  return messageToWorker(`lint findings in files you edited; fix them now:\n${shown.join("\n")}`);
}
