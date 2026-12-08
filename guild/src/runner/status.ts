/**
 * What `guild today` prints about the Runner and the Verifier queue (read-only, so no writer here): the
 * Runner's line and the Verifier lines, from runner.json and verifier-queue.json through runner/state.ts.
 */
import { isLiveGuild } from "../board/live-guild.ts";
import { liveRunner, readVerifierLock } from "./state.ts";

/** "HH:MM" of an ISO time, local; "?" when it does not parse. */
export function clock(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "?";
  return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
}

/** The first line of `guild today`: the Runner, when it started, and the Tickets in flight, or "not running". */
export function runnerLine(): string {
  const live = liveRunner();
  if (!live) return "Runner: not running";
  return `Runner: running since ${clock(live.startedAt)} (pid ${live.pid}), in flight: ${live.inFlight.join(", ") || "none"}`;
}

/** The Verifier queue now: the Ticket holding the Verifier (only while a live process holds the lock) and the Tickets waiting for it. */
export function verifierQueue(): { holder?: { ticket: string; since: string }; waiting: string[] } {
  const lock = readVerifierLock();
  if (!lock || !isLiveGuild(lock.pid)) return { waiting: [] };
  return { holder: { ticket: lock.ticket, since: lock.since }, waiting: liveRunner()?.waiting ?? [] };
}

/**
 * The Verifier queue's lines for `guild today`, under the Runner line: which Ticket holds the
 * Verifier and since when, and the Tickets waiting for it. Nothing when the queue is not held
 * by a live process.
 */
export function verifierLines(): string[] {
  const { holder, waiting } = verifierQueue();
  if (!holder) return [];
  const lines = [`Verifier: ${holder.ticket} since ${clock(holder.since)}`];
  if (waiting.length > 0) lines.push(`waiting: ${waiting.join(", ")}`);
  return lines;
}
