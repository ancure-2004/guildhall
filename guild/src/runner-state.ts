/**
 * The Runner's records under the state folder, and their one writer (ADR 0006):
 * runner.json (live state while `guild run` works), outcomes.jsonl (one line per
 * finished Ticket), and each Attempt's worker.log and verify.log. Also what
 * `guild today` prints about the Runner (runnerLine).
 */
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { asObject } from "./json.ts";
import { stateDir } from "./state.ts";

export type RunnerLive = { pid: number; startedAt: string; inFlight: string[] };

export type Outcome = {
  at: string;
  ticket: string;
  project: string;
  role: string;
  model: string;
  attempts: number;
  verifierExits: number[];
  state: "held" | "blocked";
  reason: string;
};

const runnerFile = () => join(stateDir(), "runner.json");

/** Where one Attempt keeps its files; a Worker's GUILD_STATE is its `state` folder. */
export function attemptDir(ticket: string): string {
  return join(stateDir(), "runs", ticket, "attempt-1");
}

/** Write the live state (runner.json). */
export function writeRunnerLive(live: RunnerLive): void {
  mkdirSync(stateDir(), { recursive: true });
  writeFileSync(runnerFile(), JSON.stringify(live) + "\n");
}

/** Remove the live state when the Runner ends. */
export function removeRunnerLive(): void {
  rmSync(runnerFile(), { force: true });
}

/** Save the Adapter's stdout and stderr for one Attempt (worker.log). */
export function writeWorkerLog(ticket: string, text: string): void {
  mkdirSync(attemptDir(ticket), { recursive: true });
  writeFileSync(join(attemptDir(ticket), "worker.log"), text);
}

/** Save the Verifier's stdout and stderr in the Ticket's Evidence folder (verify.log). */
export function writeVerifyLog(evidenceTicketDir: string, text: string): void {
  mkdirSync(evidenceTicketDir, { recursive: true });
  writeFileSync(join(evidenceTicketDir, "verify.log"), text);
}

/** Append one finished Ticket to the outcome log. */
export function appendOutcome(outcome: Outcome): void {
  mkdirSync(stateDir(), { recursive: true });
  appendFileSync(join(stateDir(), "outcomes.jsonl"), JSON.stringify(outcome) + "\n");
}

/** Whether a process with this pid exists (a signal 0 probe; EPERM still means it exists). */
function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The live state, or undefined when there is none or its pid is dead. */
function readRunnerLive(): RunnerLive | undefined {
  let data: Record<string, unknown> | undefined;
  try {
    data = asObject(JSON.parse(readFileSync(runnerFile(), "utf8")) as unknown);
  } catch {
    return undefined;
  }
  const pid = data?.pid;
  if (typeof pid !== "number" || !pidAlive(pid)) return undefined;
  const inFlight = Array.isArray(data?.inFlight) ? data.inFlight.filter((t): t is string => typeof t === "string") : [];
  return { pid, startedAt: typeof data?.startedAt === "string" ? data.startedAt : "", inFlight };
}

/** The first line of `guild today`: the Runner and the Tickets in flight, or "not running". */
export function runnerLine(): string {
  const live = readRunnerLive();
  if (!live) return "Runner: not running";
  return `Runner: running (pid ${live.pid}), in flight: ${live.inFlight.join(", ") || "none"}`;
}
