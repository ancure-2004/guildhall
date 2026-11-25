/**
 * The Runner's records under the state folder, and their one writer (ADR 0006):
 * runner.json (live state while `guild run` works), outcomes.jsonl (one line per
 * finished Ticket), each Attempt's worker.log and gate-report.md under state/runs/, the copies
 * a red-on-base checkout gets (base-checkout), and its verify.log under evidence/. Also what `guild today` prints about the Runner (runnerLine).
 */
import { appendFileSync, copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { asObject } from "./json.ts";
import { stateDir } from "./state.ts";

export type RunnerLive = { pid: number; startedAt: string; inFlight: string[] };

export type Outcome = {
  at: string;
  ticket: string;
  project: string;
  role: string;
  model: string;
  /** Attempts started (0 when none was). */
  attempts: number;
  /** One per Verifier run, re-runs included, in order; -1: ended by a signal. */
  verifierExits: number[];
  /** Tool calls the Workers made, summed over every Attempt (the turn budget). */
  turns: number;
  state: "held" | "blocked";
  reason: string;
};

const runnerFile = () => join(stateDir(), "runner.json");

/** Where one Attempt keeps its files: worker.log, gate-report.md, and its Worker's GUILD_STATE in `state`. */
export function attemptDir(ticket: string, attempt: number): string {
  return join(stateDir(), "runs", ticket, `attempt-${attempt}`);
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
export function writeWorkerLog(ticket: string, attempt: number, text: string): void {
  mkdirSync(attemptDir(ticket, attempt), { recursive: true });
  writeFileSync(join(attemptDir(ticket, attempt), "worker.log"), text);
}

/** Save the Gate's failure report for the Attempt about to start (gate-report.md); returns its absolute path, which the Worker is given. */
export function writeGateReport(ticket: string, attempt: number, text: string): string {
  mkdirSync(attemptDir(ticket, attempt), { recursive: true });
  const file = join(attemptDir(ticket, attempt), "gate-report.md");
  writeFileSync(file, text);
  return file;
}

/** Copy one file the branch changed into the red-on-base checkout (base-checkout), at the same relative path. */
export function copyIntoBaseCheckout(checkout: string, rel: string, source: string): void {
  mkdirSync(dirname(join(checkout, rel)), { recursive: true });
  copyFileSync(source, join(checkout, rel));
}

/** Remove what is left of a red-on-base checkout's folder after git has removed its worktree. */
export function removeBaseFolder(checkout: string): void {
  rmSync(checkout, { recursive: true, force: true });
}

/** Append Verifier output to one Attempt's Evidence folder (verify.log); a re-run appends to the same file. */
export function writeVerifyLog(evidenceAttemptDir: string, text: string): void {
  mkdirSync(evidenceAttemptDir, { recursive: true });
  appendFileSync(join(evidenceAttemptDir, "verify.log"), text.endsWith("\n") ? text : text + "\n");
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

/**
 * Whether the pid is still a guild process. Linux: /proc/<pid>/cmdline must name guild,
 * so a pid reused by another program does not count; without a readable /proc, the pid alone decides.
 */
function isGuildProcess(pid: number): boolean {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("guild");
  } catch {
    return true;
  }
}

/** The live Runner recorded in runner.json, or undefined when there is none or its pid is dead or not guild. */
export function liveRunner(): RunnerLive | undefined {
  let data: Record<string, unknown> | undefined;
  try {
    data = asObject(JSON.parse(readFileSync(runnerFile(), "utf8")) as unknown);
  } catch {
    return undefined;
  }
  const pid = data?.pid;
  if (typeof pid !== "number" || !pidAlive(pid) || !isGuildProcess(pid)) return undefined;
  const inFlight = Array.isArray(data?.inFlight) ? data.inFlight.filter((t): t is string => typeof t === "string") : [];
  return { pid, startedAt: typeof data?.startedAt === "string" ? data.startedAt : "", inFlight };
}

/** The first line of `guild today`: the Runner, when it started, and the Tickets in flight, or "not running". */
export function runnerLine(): string {
  const live = liveRunner();
  if (!live) return "Runner: not running";
  const started = new Date(live.startedAt);
  const since = Number.isNaN(started.getTime()) ? "?" : `${String(started.getHours()).padStart(2, "0")}:${String(started.getMinutes()).padStart(2, "0")}`;
  return `Runner: running since ${since} (pid ${live.pid}), in flight: ${live.inFlight.join(", ") || "none"}`;
}
