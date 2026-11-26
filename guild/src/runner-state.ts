/**
 * The Runner's records under the state folder, and their one writer (ADR 0006):
 * runner.json (live state while `guild run` works), outcomes.jsonl (one line per
 * finished Ticket), verifier-queue.json (the lock the Verifier queue holds, runner-queue.ts),
 * each Attempt's worker.log (streamed as the Worker writes) and gate-report.md under state/runs/, the copies
 * a red-on-base checkout gets (`runs/<ticket>/base-attempt-<n>`), and its verify.log under evidence/. Status reads for `guild today` are in runner-status.ts.
 */
import { appendFileSync, closeSync, copyFileSync, linkSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { asObject } from "./json.ts";
import { reachableWithoutLinks } from "./regular-file.ts";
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

/** One Attempt in an outcome line: its number, the tool calls its Worker made, how it ended (the Gate step that failed, "Verifier exit n", "held", "hard stop", "alarm", "interrupted", "adapter could not start", "gate blocked") and the seconds from its start to its end. */
export type AttemptRecord = { attempt: number; turns: number; end: string; seconds: number };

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
  /** One entry per Attempt started, in order; the turns add up to `turns`. */
  perAttempt: AttemptRecord[];
  state: "held" | "blocked";
  reason: string;
};

const runnerFile = () => join(stateDir(), "runner.json");
const lockFile = () => join(stateDir(), "verifier-queue.json");

/** Where one Attempt keeps its files: worker.log, gate-report.md, and its Worker's GUILD_STATE in `state`. */
export function attemptDir(ticket: string, attempt: number): string {
  return join(stateDir(), "runs", ticket, `attempt-${attempt}`);
}

/** A file's text, or undefined when there is no such file. */
function readText(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
}

/** A temporary name beside `file`, unique to this process and this call. */
const tempName = (file: string, tag: string): string => `${file}.${tag}.${process.pid}.${randomUUID()}.tmp`;

/**
 * Create `file` with `text` as its whole content, exclusively: the text goes to a temporary file beside
 * it, which is then linked to the name (link fails when the name exists), so no reader sees the file
 * empty or partial. True when this call created it.
 */
function claimFile(file: string, text: string): boolean {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = tempName(file, "claim");
  writeFileSync(tmp, text);
  try {
    linkSync(tmp, file);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw err;
  } finally {
    rmSync(tmp, { force: true });
  }
}

/** Replace `file`'s content with `text` in one step: a temporary file renamed over the name, so no reader sees a partial file. */
function replaceFile(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = tempName(file, "write");
  writeFileSync(tmp, text);
  renameSync(tmp, file);
}

/**
 * Remove a file judged stale (it read as `staleText`). It is first moved to a unique name, so a racing
 * taker cannot remove a fresh file that took the name. When what was moved is not the stale text, a fresh
 * claim got in first: the moved file is linked back, unless the name is taken again (then it is dropped).
 */
function takeOverStale(file: string, staleText: string): void {
  const aside = tempName(file, "stale");
  try {
    renameSync(file, aside);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
    throw err;
  }
  if (readText(aside) !== staleText) linkBack(aside, file);
  rmSync(aside, { force: true });
}

/** Link a moved file back to its name; when the name is taken again, the moved file is dropped (the name keeps its file). */
function linkBack(moved: string, file: string): void {
  try {
    linkSync(moved, file);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
  }
}

/** The live state as runner.json holds it: one line of JSON. */
const runnerText = (live: RunnerLive): string => JSON.stringify(live) + "\n";

/** Write the live state (runner.json), replacing it in one step so `guild today` never reads a partial file. */
export function writeRunnerLive(live: RunnerLive): void {
  replaceFile(runnerFile(), runnerText(live));
}

/**
 * Claim the Runner by creating runner.json exclusively: undefined when this Runner now holds it, else the
 * live Runner that holds it. A stale runner.json (its pid is no live guild process) is taken over once, and
 * the claim is tried again. Recovery of stranded Tickets runs only after a claim.
 */
export function claimRunner(live: RunnerLive): RunnerLive | undefined {
  for (let tries = 0; tries < 2; tries++) {
    if (claimFile(runnerFile(), runnerText(live))) return undefined;
    const held = liveRunner();
    if (held !== undefined) return held;
    breakStaleRunner();
  }
  throw new Error("could not claim runner.json");
}

/** Take over runner.json when the Runner its text names is no longer a live guild process. */
function breakStaleRunner(): void {
  const text = readText(runnerFile());
  if (text === undefined) return;
  const held = parseRunner(text);
  if (held !== undefined && isLiveGuild(held.pid)) return;
  takeOverStale(runnerFile(), text);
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

/** Copy one regular file the branch changed into the red-on-base checkout (`runs/<ticket>/base-attempt-<n>`), at the same relative path; false, and nothing copied, when the path reaches a symlink or a non-regular file (regular-file.ts). */
export function copyIntoBaseCheckout(copy: string, checkout: string, rel: string): boolean {
  if (!reachableWithoutLinks(copy, rel, true) || !reachableWithoutLinks(checkout, rel, false)) return false;
  mkdirSync(dirname(join(checkout, rel)), { recursive: true });
  copyFileSync(join(copy, rel), join(checkout, rel));
  return true;
}

/** Remove a red-on-base checkout's folder (a clone of its own, so nothing else refers to it). */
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

/** The Verifier queue's lock from the lock file's text, or undefined when it does not parse. */
function parseLock(text: string | undefined): VerifierLock | undefined {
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

/** Take the Verifier queue's lock: true when this call created lock file (its whole content at once, see claimFile). */
export function createVerifierLock(lock: VerifierLock): boolean {
  return claimFile(lockFile(), JSON.stringify(lock) + "\n");
}

/** The Verifier queue's lock, or undefined when there is no lock file or it does not parse. */
export function readVerifierLock(): VerifierLock | undefined {
  return parseLock(readText(lockFile()));
}

/** Take over the Verifier queue's lock when its holder is not a live guild process (or the file does not parse). */
export function breakStaleVerifierLock(): void {
  const text = readText(lockFile());
  if (text === undefined) return;
  const held = parseLock(text);
  if (held !== undefined && isLiveGuild(held.pid)) return;
  takeOverStale(lockFile(), text);
}

/** Release the Verifier queue's lock, but only while the lock file still names this holder (its pid and ticket). */
export function releaseVerifierLock(lock: VerifierLock): void {
  const held = readVerifierLock();
  if (held?.pid === lock.pid && held.ticket === lock.ticket) rmSync(lockFile(), { force: true });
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

/** The Runner that runner.json's text names, or undefined when it does not parse or names no pid. */
function parseRunner(text: string | undefined): RunnerLive | undefined {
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
