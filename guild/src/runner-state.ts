/**
 * The Runner's records under the state folder, and their one writer (ADR 0006):
 * runner.json (live state while `guild run` works), outcomes.jsonl (one line per
 * finished Ticket), verifier-queue.json (the lock the Verifier queue holds, runner-queue.ts),
 * each Attempt's worker.log (streamed as the Worker writes) and gate-report.md under state/runs/, the copies
 * a red-on-base checkout gets (base-checkout), and its verify.log under evidence/. Also what `guild today` prints about the Runner and the Verifier queue (runnerLine, verifierLines).
 */
import { appendFileSync, closeSync, copyFileSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { asObject } from "./json.ts";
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
const lockFile = () => join(stateDir(), "verifier-queue.json");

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

/** Open one Attempt's worker.log (new, truncated) for the Adapter's output, which goes in as it arrives. Returns its fd: appendLog, then closeLog. */
export function openWorkerLog(ticket: string, attempt: number): number {
  mkdirSync(attemptDir(ticket, attempt), { recursive: true });
  return openSync(join(attemptDir(ticket, attempt), "worker.log"), "w");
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

/**
 * Open one Verifier run's verify.log in the Attempt's Evidence folder (appended, so a re-run follows the
 * first run), with a header line. Returns its fd: appendLog as the output arrives, then closeLog.
 */
export function openVerifyLog(evidenceAttemptDir: string, runNumber: number): number {
  mkdirSync(evidenceAttemptDir, { recursive: true });
  const fd = openSync(join(evidenceAttemptDir, "verify.log"), "a");
  writeSync(fd, `== Verifier run ${runNumber} ==\n`);
  return fd;
}

/** Write a piece of a log as it arrives (the fd from openWorkerLog or openVerifyLog). */
export function appendLog(fd: number, text: string): void {
  writeSync(fd, text);
}

/** Write a log's last piece, if any, then close its fd. */
export function closeLog(fd: number, tail = ""): void {
  if (tail !== "") writeSync(fd, tail);
  closeSync(fd);
}

/** Append one finished Ticket to the outcome log. */
export function appendOutcome(outcome: Outcome): void {
  mkdirSync(stateDir(), { recursive: true });
  appendFileSync(join(stateDir(), "outcomes.jsonl"), JSON.stringify(outcome) + "\n");
}

/**
 * Take the Verifier queue's lock by creating verifier-queue.json exclusively (`wx`): true when
 * this call created it, false when a lock file already exists.
 */
export function createVerifierLock(lock: VerifierLock): boolean {
  mkdirSync(stateDir(), { recursive: true });
  try {
    writeFileSync(lockFile(), JSON.stringify(lock) + "\n", { flag: "wx" });
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw err;
  }
}

/** The Verifier queue's lock, or undefined when there is no lock file or it does not parse. */
export function readVerifierLock(): VerifierLock | undefined {
  try {
    const data = asObject(JSON.parse(readFileSync(lockFile(), "utf8")) as unknown);
    const { pid, ticket, since } = data ?? {};
    if (typeof pid !== "number" || typeof ticket !== "string" || typeof since !== "string") return undefined;
    return { pid, ticket, since };
  } catch {
    return undefined;
  }
}

/** Release the Verifier queue's lock (or clear a stale one). */
export function removeVerifierLock(): void {
  rmSync(lockFile(), { force: true });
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

/** Whether the pid is a live guild process: the test for a Runner's or a Verifier lock's holder. */
export function isLiveGuild(pid: number): boolean {
  return pidAlive(pid) && isGuildProcess(pid);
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
  if (typeof pid !== "number" || !isLiveGuild(pid)) return undefined;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((t): t is string => typeof t === "string") : []);
  return { pid, startedAt: typeof data?.startedAt === "string" ? data.startedAt : "", inFlight: list(data?.inFlight), waiting: list(data?.waiting) };
}

/** "HH:MM" of an ISO time, local; "?" when it does not parse. */
function clock(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "?";
  return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
}

/** The start time of the live Runner, as `guild run` refuses with it ("HH:MM"), or undefined when none runs. */
export function runningSince(): { since: string; pid: number } | undefined {
  const live = liveRunner();
  return live === undefined ? undefined : { since: clock(live.startedAt), pid: live.pid };
}

/** The first line of `guild today`: the Runner, when it started, and the Tickets in flight, or "not running". */
export function runnerLine(): string {
  const live = liveRunner();
  if (!live) return "Runner: not running";
  return `Runner: running since ${clock(live.startedAt)} (pid ${live.pid}), in flight: ${live.inFlight.join(", ") || "none"}`;
}

/**
 * The Verifier queue's lines for `guild today`, under the Runner line: which Ticket holds the
 * Verifier and since when, and the Tickets waiting for it. Nothing when the queue is not held
 * by a live process.
 */
export function verifierLines(): string[] {
  const lock = readVerifierLock();
  if (!lock || !isLiveGuild(lock.pid)) return [];
  const lines = [`Verifier: ${lock.ticket} since ${clock(lock.since)}`];
  const waiting = liveRunner()?.waiting ?? [];
  if (waiting.length > 0) lines.push(`waiting: ${waiting.join(", ")}`);
  return lines;
}
