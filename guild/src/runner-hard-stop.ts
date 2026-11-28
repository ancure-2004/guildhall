/**
 * The turn budget across one Ticket's Attempts (spec 0003 stories 11 and 12). A Worker that hits the hard stop is stopped, and
 * the Gate then judges what its copy holds (runner-ticket.ts); this module holds the rest: the stop count each Attempt gets
 * (`turns.stop` may be a list: the next Attempt moves to the next entry, staying at the last, only after an Attempt that hit the
 * hard stop AND changed the copy's files) and the reason a last Attempt that hit the hard stop and failed the Gate is Blocked.
 * Progress is decided without the copy's git (ADR 0008): the content fingerprint of copy-changes.ts, read-only, before and after
 * the Worker. It is taken only while a later entry exists to move to.
 */
import { stopCount, stopFor } from "./config.ts";
import { changesBetween, copyChanges, type CopyChanges } from "./copy-changes.ts";
import { turnBudget } from "./turn-budget.ts";

/** One Ticket's turn budget: the stop entries, which one the next Attempt uses, and the copy's fingerprint before the running Worker. */
export type StopPlan = { stop: number | number[]; index: number; before?: CopyChanges; next?: boolean; commit?: boolean };

/** The plan a Ticket starts with: the first entry of the configured turns.stop. */
export function newStopPlan(): StopPlan {
  return { stop: turnBudget().turns.stop, index: 0 };
}

/** The hard stop the next Attempt's Worker gets. */
export function stopOf(plan: StopPlan): number {
  return plan.commit === true ? COMMIT_STOP : stopFor(plan.stop, plan.index);
}

/** The turns a commit Attempt gets. */
export const COMMIT_STOP = 15;

/**
 * Called at the start of each Attempt: whether it is a commit Attempt (the last one hit the hard stop and the Gate failed what it left,
 * so `failed`; never two in a row), and the line the Runner says for it. A commit Attempt gets COMMIT_STOP turns and the commit prompt.
 */
export function beginAttempt(plan: StopPlan, failed: boolean, attempt: number, attempts: number): string {
  plan.commit = plan.next === true && failed;
  plan.next = false;
  return plan.commit ? `attempt ${attempt} of ${attempts} is a commit Attempt (${COMMIT_STOP} turns) after the hard stop` : `attempt ${attempt} of ${attempts}`;
}

/** The turn badges an Attempt's Worker gets: its hard stop, and GUILD_COMMIT_ATTEMPT on a commit Attempt (the Adapter then asks only for the commit). */
export function turnEnv(plan: StopPlan): NodeJS.ProcessEnv {
  return { GUILD_TURN_STOP: String(stopOf(plan)), ...(plan.commit === true ? { GUILD_COMMIT_ATTEMPT: "1" } : {}) };
}

/** Before a Worker starts: fingerprint the copy, when a later entry exists to move to. */
export function beforeWorker(plan: StopPlan, master: string, copy: string, base: string): void {
  plan.before = plan.commit !== true && plan.index + 1 < stopCount(plan.stop) ? copyChanges(master, copy, base) : undefined;
}

/** After a Worker ends: move to the next entry when it hit the hard stop and the copy's files changed during its Attempt. */
export function afterWorker(plan: StopPlan, hardStopped: boolean, master: string, copy: string, base: string): void {
  const before = plan.before;
  plan.before = undefined;
  plan.next = hardStopped && plan.commit !== true;
  if (!hardStopped || before === undefined) return;
  const after = copyChanges(master, copy, base);
  if (after !== undefined && changesBetween(before, after).length > 0) plan.index++;
}

/** The Blocked reason of a last Attempt that hit the hard stop and then failed the Gate: still "too big, split it", naming the hard stop and the Gate failure. */
export function tooBigReason(stop: number, failure: string, evidence: string): string {
  return `too big, split it: the Worker hit the ${stop}-turn hard stop, and the Gate failed what it left; last: ${failure}; Evidence: ${evidence}`;
}
