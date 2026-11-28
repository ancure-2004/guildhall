/**
 * The reads of the Runner's records (split out of runner-state.ts, Day 6 ticket C4.2): runner.json, the Verifier queue's lock and
 * where an Attempt keeps its files. It writes nothing; runner-state.ts is their one writer and re-exports these.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { asObject } from "./json.ts";
import { isLiveGuild } from "./live-guild.ts";
import { stateDir } from "./state.ts";

export type RunnerLive = {
  pid: number;
  startedAt: string;
  inFlight: string[];
  /** Tickets waiting for the Verifier queue, in the order they started waiting. */
  waiting: string[];
};

/** The Verifier queue's lock: the process (the Runner's pid), the Ticket holding the Verifier, and when it took it. */
export type VerifierLock = { pid: number; ticket: string; since: string };

/** Where runner.json and the Verifier queue's lock live. */
export const runnerFile = () => join(stateDir(), "runner.json");
/** The Verifier queue's lock file. */
export const lockFile = () => join(stateDir(), "verifier-queue.json");

/** Where one Attempt keeps its files: worker.log, gate-report.md, and its Worker's GUILD_STATE in `state`. */
export function attemptDir(ticket: string, attempt: number): string {
  return join(stateDir(), "runs", ticket, `attempt-${attempt}`);
}

/** A file's text, or undefined when there is no such file. */
export function readText(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
}

/** The Verifier queue's lock from the lock file's text, or undefined when it does not parse. */
export function parseLock(text: string | undefined): VerifierLock | undefined {
  if (text === undefined) return undefined;
  try {
    const data = asObject(JSON.parse(text) as unknown);
    const { pid, ticket, since } = data ?? {};
    if (typeof pid !== "number" || typeof ticket !== "string" || typeof since !== "string") return undefined;
    return { pid, ticket, since };
  } catch {
    return undefined;
  }
}

/** The Verifier queue's lock, or undefined when there is no lock file or it does not parse. */
export function readVerifierLock(): VerifierLock | undefined {
  return parseLock(readText(lockFile()));
}

/** The Runner that runner.json's text names, or undefined when it does not parse or names no pid. */
export function parseRunner(text: string | undefined): RunnerLive | undefined {
  if (text === undefined) return undefined;
  let data: Record<string, unknown> | undefined;
  try {
    data = asObject(JSON.parse(text) as unknown);
  } catch {
    return undefined;
  }
  const pid = data?.pid;
  if (typeof pid !== "number") return undefined;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((t): t is string => typeof t === "string") : []);
  return { pid, startedAt: typeof data?.startedAt === "string" ? data.startedAt : "", inFlight: list(data?.inFlight), waiting: list(data?.waiting) };
}

/** The live Runner recorded in runner.json, or undefined when there is none or its pid is dead or not guild. */
export function liveRunner(): RunnerLive | undefined {
  const live = parseRunner(readText(runnerFile()));
  return live !== undefined && isLiveGuild(live.pid) ? live : undefined;
}
