/** The Backlog hold a Ticket's end writes, from the end alone (so the start sweep can write the same hold back from an outcome line). */
import { BLOCKED_HOLD, PASSED_HOLD, READY_HOLD } from "./backlog.ts";

/** What a Ticket's end says: its state, the PR of a Ready one, and its reason (a `Finish` fits, and so does an outcome line once read). */
export type EndLike = { state: "held" | "ready" | "blocked"; pr?: string; reason: string };

/** The Backlog hold a Ticket's end writes: its kind and reason text. */
export function endHold(finish: EndLike): { kind: typeof PASSED_HOLD | typeof BLOCKED_HOLD | typeof READY_HOLD; reason: string } {
  if (finish.state === "ready") return { kind: READY_HOLD, reason: `Ready: ${finish.pr ?? finish.reason}` };
  if (finish.state === "held") return { kind: PASSED_HOLD, reason: finish.reason };
  return { kind: BLOCKED_HOLD, reason: `Blocked: ${finish.reason}` };
}
