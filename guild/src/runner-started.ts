/** The start marker of a Ticket (`state/runs/<ticket>/started.json`): a later Runner compares it with the Ticket's last outcome line to tell an ended Ticket from a stranded one. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { asObject } from "./json.ts";
import { writeRunFile } from "./runner-state.ts";
import { stateDir } from "./state.ts";

/** Mark that the Runner is starting `ticket` now. */
export function markStarted(ticket: string): void {
  writeRunFile(ticket, "started.json", JSON.stringify({ at: new Date().toISOString() }) + "\n");
}

/** When the Runner last started a Ticket, or undefined when no start was marked. */
export function startedAt(ticket: string): string | undefined {
  try {
    const at = asObject(JSON.parse(readFileSync(join(stateDir(), "runs", ticket, "started.json"), "utf8")) as unknown)?.at;
    return typeof at === "string" ? at : undefined;
  } catch {
    return undefined;
  }
}
