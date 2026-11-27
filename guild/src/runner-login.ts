/**
 * The Runner's side of agy's file login (day-4 ticket 17; adapters/agy/login.ts): where the Guild login folder is for the
 * Workers it starts, and the Block line for a Worker that could not log in. The Adapter refuses a missing login with
 * LOGIN_MISSING_EXIT before any agy starts; agy waiting for a browser sign-in (an expired login) shows in the Worker's log.
 * Both Block the Ticket with no further Attempt (runner-ticket.ts, runner-review.ts). This module writes nothing.
 */
import { existsSync, readFileSync } from "node:fs";
import { loginExpired, loginFolder, loginLine, LOGIN_MISSING_EXIT, tokenProblem } from "../../adapters/agy/login.ts";
import { stateDir } from "./state.ts";

/** The Guild login folder the Workers this Runner starts read, as GUILD_LOGIN_DIR. */
export function loginDir(): string {
  return loginFolder(stateDir());
}

/** The Block line when a Worker could not log in, or undefined when it did: its exit code, or agy's waiting line in the log (`logFile`, may be absent) of a Worker that failed (a Worker that ended well, or was stopped by a signal, is never Blocked for printing that line). */
export function loginProblem(status: number | null, logFile: string): string | undefined {
  if (status === LOGIN_MISSING_EXIT) return loginLine(loginDir(), tokenProblem(loginDir()) ?? "is missing");
  if (status === null || status === 0) return undefined;
  const log = existsSync(logFile) ? readFileSync(logFile, "utf8") : "";
  if (loginExpired(log)) return loginLine(loginDir(), "has expired");
  return undefined;
}
