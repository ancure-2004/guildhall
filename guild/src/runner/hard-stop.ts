/**
 * The turn budget across one Ticket's Attempts (spec 0003 stories 11 and 12). A Worker that hits the hard stop is stopped, and
 * the Gate then judges what its copy holds right away (runner/ticket.ts). This module holds the stop count each Attempt gets
 * (`turns.stop` may be a list: the next Attempt moves to the next entry, staying at the last, only after an Attempt that hit the
 * hard stop AND changed the copy's files) and the reason a last Attempt that hit the hard stop and failed the Gate is Blocked.
 * Progress is decided without the copy's git (ADR 0008): the content fingerprint of copy-changes.ts, read-only, before and after
 * the Worker. It is taken only while a later entry exists to move to.
 */
import { stopCount, stopFor } from "../config/config.ts";
import { changesBetween, copyChanges, type CopyChanges } from "../tickets/copy-changes.ts";
import { turnBudget } from "../config/turn-budget.ts";

/** One Ticket's turn budget: the stop entries, which one the next Attempt uses, and the copy's fingerprint before the running Worker. */
export type StopPlan = { stop: number | number[]; index: number; before?: CopyChanges };

/** The plan a Ticket starts with: the first entry of the configured turns.stop. */
export function newStopPlan(): StopPlan {
  return { stop: turnBudget().turns.stop, index: 0 };
}

/** The hard stop the next Attempt's Worker gets. */
export function stopOf(plan: StopPlan): number {
  return stopFor(plan.stop, plan.index);
}

/** The line the Runner prints at the start of an Attempt. */
export function beginAttempt(attempt: number, attempts: number): string {
  return `attempt ${attempt} of ${attempts}`;
}

/** The turn badge an Attempt's Worker gets: its hard stop. */
export function turnEnv(plan: StopPlan): NodeJS.ProcessEnv {
  return { GUILD_TURN_STOP: String(stopOf(plan)) };
}

/** Before a Worker starts: fingerprint the copy, when a later entry exists to move to. */
export function beforeWorker(plan: StopPlan, master: string, copy: string, base: string): void {
  plan.before = plan.index + 1 < stopCount(plan.stop) ? copyChanges(master, copy, base) : undefined;
}

/** After a Worker ends: move to the next entry when it hit the hard stop and the copy's files changed during its Attempt. */
export function afterWorker(plan: StopPlan, hardStopped: boolean, master: string, copy: string, base: string): void {
  const before = plan.before;
  plan.before = undefined;
  if (!hardStopped || before === undefined) return;
  const after = copyChanges(master, copy, base);
  if (after !== undefined && changesBetween(before, after).length > 0) plan.index++;
}

/** The Blocked reason of a last Attempt that hit the hard stop and then failed the Gate: still "too big, split it", naming the hard stop and the Gate failure. */
export function tooBigReason(stop: number, failure: string, evidence: string): string {
  return `too big, split it: the Worker hit the ${stop}-turn hard stop, and the Gate failed what it left; last: ${failure}; Evidence: ${evidence}`;
}
