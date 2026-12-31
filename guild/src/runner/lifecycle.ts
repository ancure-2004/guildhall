/**
 * Ticket start/end lifecycle and crash recovery: the start marker (`state/runs/<ticket>/started.json`, counting outcome lines rather
 * than clock times), `recordEnd` (writing the Backlog hold, the outcome line, and structured NDJSON lifecycle events `Ready`/`Blocked`
 * through runner/state.ts), and `endedHold` for restoring a lost Backlog hold when a Runner crashed right after recording an outcome.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Item } from "../tickets/backlog.ts";
import { endHold } from "../tickets/end-hold.ts";
import { errorMessage } from "../config/errors.ts";
import { asObject } from "../config/json.ts";
import { readOutcomes } from "../board/outcomes-read.ts";
import { stateDir } from "../config/state.ts";
import { holdTicket } from "../tickets/tickets.ts";
import type { ReviewLog } from "./review.ts";
import { appendLifecycleEvent, appendOutcome, writeRunFile, type AttemptRecord, type LifecycleEvent, type LifecycleEventKind } from "./state.ts";

/** The text a failed hold write adds to an outcome line's reason (`recordEnd`). */
const HOLD_FAILURE = "; recording the end failed:";

/** How one Ticket ended: its state (ready: its PR is open, `pr` is the link), the reason, every Verifier exit code in order, the Attempts started, the turns its Workers used, and each Attempt's record (perAttempt). */
export type Finish = { state: "held" | "ready" | "blocked"; reason: string; pr?: string; verifierExits: number[]; attempts: number; turns: number; perAttempt: AttemptRecord[]; review?: ReviewLog };

/** The Ticket's role, model and where it ran, once its file is read (empty, and local, when it never was). */
export type Seen = { role: string; model: string; where: "local" | "cloud" };

export const blocked = (reason: string, verifierExits: number[] = [], attempts = 0, turns = 0, perAttempt: AttemptRecord[] = []): Finish => ({ state: "blocked", reason, verifierExits, attempts, turns, perAttempt });

/** Outcome lines per Ticket id in the log. */
export function outcomeCounts(lines: Array<Record<string, unknown>>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const o of lines) if (typeof o.ticket === "string") counts.set(o.ticket, (counts.get(o.ticket) ?? 0) + 1);
  return counts;
}

/** Mark that the Runner is starting `ticket` now. */
export function markStarted(ticket: string): void {
  const outcomes = outcomeCounts(readOutcomes()).get(ticket) ?? 0;
  writeRunFile(ticket, "started.json", JSON.stringify({ outcomes }) + "\n");
}

/** The outcome lines the Ticket had when it was last started, or undefined when no start was marked. */
export function startedWith(ticket: string): number | undefined {
  try {
    const n = asObject(JSON.parse(readFileSync(join(stateDir(), "runs", ticket, "started.json"), "utf8")) as unknown)?.outcomes;
    return typeof n === "number" ? n : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The hold to put back for a Ticket that already ended: the log has more lines for it than it had at its last start.
 * Undefined when it did not (no line after the start, no marker, or a last line that is not an end).
 */
export function endedHold(id: string, lines: Array<Record<string, unknown>>, counts: Map<string, number>) {
  const started = startedWith(id);
  if (started === undefined || (counts.get(id) ?? 0) <= started) return undefined;
  const last = lines.filter((o) => o.ticket === id).pop();
  const state = last?.state;
  if (typeof last?.reason !== "string" || (state !== "held" && state !== "ready" && state !== "blocked")) return undefined;
  const cut = last.reason.indexOf(HOLD_FAILURE);
  return endHold({ state, reason: cut < 0 ? last.reason : last.reason.slice(0, cut), ...(typeof last.pr === "string" ? { pr: last.pr } : {}) });
}

/** Append one structured NDJSON lifecycle event, logging and ignoring errors so event emission never stops the Runner. */
export function emitLifecycleEvent(input: Omit<LifecycleEvent, "schemaVersion" | "at"> & { at?: string }): void {
  try {
    appendLifecycleEvent({ schemaVersion: 1, at: input.at ?? new Date().toISOString(), ...input });
  } catch (err) {
    console.error(`${input.ticket}: could not write lifecycle event: ${errorMessage(err)}`);
  }
}

/**
 * Record how a Ticket ended: its Backlog hold, its outcome line, and (for Ready/Blocked) its NDJSON lifecycle event.
 * A failed hold is written into the outcome line's reason, and a failed outcome or event write is reported; none stops the queue.
 */
export function recordEnd(item: Item, finish: Finish, seen: Seen): void {
  let failure = "";
  const hold = endHold(finish);
  try {
    holdTicket(item.id, hold.kind, hold.reason);
  } catch (err) {
    failure = `${HOLD_FAILURE} ${errorMessage(err)}`;
  }
  const at = new Date().toISOString();
  try {
    appendOutcome({
      at,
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
  const event: LifecycleEventKind | undefined = finish.state === "ready" ? "Ready" : finish.state === "blocked" ? "Blocked" : undefined;
  if (event !== undefined) {
    emitLifecycleEvent({
      at,
      event,
      ticket: item.id,
      project: item.project,
      ...(finish.pr === undefined ? {} : { pr: finish.pr }),
      reason: finish.reason + failure,
    });
  }
}
