/**
 * The one writer of a Ticket's throwaway home (ADR 0006; day-4 ticket 14): the folder every boxed step of the Ticket gets as
 * HOME, on disk under the Ticket's records (`<state>/runs/<ticket>/home`), so package caches live there and not in the
 * user's home or in memory. Called outside the box, before any boxed step starts.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { stateDir } from "./state.ts";

/** The Ticket's throwaway home, made when it is missing. */
export function ticketHome(ticket: string): string {
  const dir = join(stateDir(), "runs", ticket, "home");
  mkdirSync(dir, { recursive: true });
  return dir;
}
