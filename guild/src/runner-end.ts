/**
 * How a Ticket ended and how that end is recorded (split out of runner-ticket.ts, Day 6 ticket C4.2): the Finish a Ticket's run
 * returns, and recordEnd, which writes its Backlog hold, then its outcome line through runner-state.ts.
 */
import type { Item } from "./backlog.ts";
import { endHold } from "./end-hold.ts";
import { errorMessage } from "./errors.ts";
import type { ReviewLog } from "./runner-review.ts";
import { appendOutcome, type AttemptRecord } from "./runner-state.ts";
import { holdTicket } from "./tickets.ts";

/** How one Ticket ended: its state (ready: its PR is open, `pr` is the link), the reason, every Verifier exit code in order, the Attempts started, the turns its Workers used, and each Attempt's record (perAttempt). */
export type Finish = { state: "held" | "ready" | "blocked"; reason: string; pr?: string; verifierExits: number[]; attempts: number; turns: number; perAttempt: AttemptRecord[]; review?: ReviewLog };

/** The Ticket's role, model and where it ran, once its file is read (empty, and local, when it never was). */
export type Seen = { role: string; model: string; where: "local" | "cloud" };

export const blocked = (reason: string, verifierExits: number[] = [], attempts = 0, turns = 0, perAttempt: AttemptRecord[] = []): Finish => ({ state: "blocked", reason, verifierExits, attempts, turns, perAttempt });

/**
 * Record how a Ticket ended: its Backlog hold, then its outcome line. A failed hold is
 * written into the outcome line's reason, and a failed outcome write is reported; neither
 * stops the queue.
 */
export function recordEnd(item: Item, finish: Finish, seen: Seen): void {
  let failure = "";
  const hold = endHold(finish);
  try {
    holdTicket(item.id, hold.kind, hold.reason);
  } catch (err) {
    failure = `; recording the end failed: ${errorMessage(err)}`;
  }
  try {
    appendOutcome({
      at: new Date().toISOString(),
      ticket: item.id,
      project: item.project,
      role: seen.role,
      model: seen.model,
      where: seen.where,
      attempts: finish.attempts,
      verifierExits: finish.verifierExits,
      turns: finish.turns,
      perAttempt: finish.perAttempt,
      reviewer: finish.review?.model ?? "",
      reviewMustFix: finish.review?.mustFix ?? [],
      state: finish.state,
      ...(finish.pr === undefined ? {} : { pr: finish.pr }),
      reason: finish.reason + failure,
    });
  } catch (err) {
    console.error(`${item.id}: could not write the outcome line: ${errorMessage(err)}`);
  }
}
