/**
 * The start marker of a Ticket (`state/runs/<ticket>/started.json`): how many outcome lines the Ticket had when the Runner started it.
 * A later Runner finds a Ticket in flight with more lines than that: it ended (its end is in the log) and only its Backlog hold was lost.
 * The marker stays after a normal end: when the hold write failed, the next Runner still needs it to see the end; each start replaces it.
 * Counting lines, not comparing times, keeps it right when the clock steps or two writes tie.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { asObject } from "./json.ts";
import { readOutcomes } from "./outcomes-read.ts";
import { writeRunFile } from "./runner-state.ts";
import { stateDir } from "./state.ts";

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
