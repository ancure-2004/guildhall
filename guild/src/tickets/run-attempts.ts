/** The Attempt numbers of a Ticket's run records under the Home's state (read only; shared by `guild board` and `guild peek`). */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { stateDir } from "../config/state.ts";

/** The highest Attempt number under a Ticket's run records (0 when it has none). */
export function lastAttempt(ticket: string): number {
  const dir = join(stateDir(), "runs", ticket);
  if (!existsSync(dir)) return 0;
  return Math.max(0, ...readdirSync(dir).map((n) => Number(/^attempt-(\d+)$/.exec(n)?.[1] ?? 0)));
}
