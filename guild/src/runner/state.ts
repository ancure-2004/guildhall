/**
 * The Runner's records under the state folder, and their one writer (ADR 0006):
 * runner.json (live state while `guild run` works), outcomes.jsonl (one line per
 * finished Ticket), verifier-queue.json (the lock the Verifier queue holds, gate/run.ts),
 * each Attempt's worker.log (streamed as the Worker writes), gate-report.md and must-fix.md under state/runs/, each Reviewer round's
 * `review-<n>/` (worker.log, diff.patch, pr-summary.md) and the Ticket's `review.json`, all written without following a link, the copies
 * a red-on-base checkout gets (`runs/<ticket>/base-attempt-<n>`), and its verify.log and before.json (gate/before.ts) under evidence/. Status reads for `guild today` are in runner/status.ts.
 */
import { appendFileSync, closeSync, constants, copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, openSync, readdirSync, renameSync, rmSync, readFileSync, writeFileSync, writeSync } from "node:fs";
import { asObject } from "../config/json.ts";
import { randomUUID } from "node:crypto";
import { dirname, join, relative } from "node:path";
import { isLiveGuild } from "../board/live-guild.ts";
import { reachableWithoutLinks } from "../sandbox/regular-file.ts";
import type { LandedOutcome, Outcome } from "../board/outcome-types.ts";
import { stateDir } from "../config/state.ts";

export type { AttemptRecord, LandedOutcome, Outcome } from "../board/outcome-types.ts";

export type RunnerLive = {
  pid: number;
  startedAt: string;
  inFlight: string[];
  /** Tickets waiting for the Verifier queue, in the order they started waiting. */
  waiting: string[];
  /** Present while `guild run --watch` is sleeping between polls. */
  watching?: { intervalSeconds: number; nextPollAt: string };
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
  const w = asObject(data?.watching);
  const watching =
    w && typeof w.intervalSeconds === "number" && typeof w.nextPollAt === "string"
      ? { intervalSeconds: w.intervalSeconds, nextPollAt: w.nextPollAt }
      : undefined;
  return { pid, startedAt: typeof data?.startedAt === "string" ? data.startedAt : "", inFlight: list(data?.inFlight), waiting: list(data?.waiting), ...(watching ? { watching } : {}) };
}

/** The live Runner recorded in runner.json, or undefined when there is none or its pid is dead or not guild. */
export function liveRunner(): RunnerLive | undefined {
  const live = parseRunner(readText(runnerFile()));
  return live !== undefined && isLiveGuild(live.pid) ? live : undefined;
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

/** `file` (under the state folder) when no part of its path below the state folder is a link and its last part is no folder or special file; otherwise it throws, so a planted link is never followed. */
function noLinks(file: string, root = stateDir()): string {
  const rel = relative(root, file);
  if (rel.startsWith("..") || !reachableWithoutLinks(root, rel, false)) throw new Error(`refusing to write ${file}: a link or non-regular file is in the way`);
  return file;
}

/** Make a folder under the state folder (a Reviewer round's, say), refusing a path that goes through a link. */
export function makeRunDir(dir: string): void {
  noLinks(join(dir, "x"));
  mkdirSync(dir, { recursive: true });
}

/** Open a file under the state folder for writing, new and truncated, refusing a link (O_NOFOLLOW, and no link on the way). Returns its fd. */
function openFresh(file: string, root?: string): number {
  noLinks(file, root);
  mkdirSync(dirname(file), { recursive: true });
  return openSync(file, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW, 0o644);
}

/** Open a worker.log (new, truncated) in `dir`, made when it is missing: an Attempt's, or a Reviewer round's (runner/review.ts). Returns its fd. */
export function openLogIn(dir: string): number {
  return openFresh(join(dir, "worker.log"));
}

/** Write one file under `runs/<ticket>/` (the Reviewer's inputs and records, a must-fix list, a Gate report), replacing it and never following a link; returns its absolute path. */
export function writeRunFile(ticket: string, rel: string, text: string): string {
  const file = join(stateDir(), "runs", ticket, rel);
  writeFresh(file, text);
  return file;
}

/** Write `text` to `file` under `root` (the state folder, or an Attempt's Evidence folder), replacing it and never following a link. */
export function writeFresh(file: string, text: string, root?: string): void {
  const fd = openFresh(file, root);
  try { writeSync(fd, text); } finally { closeSync(fd); }
}

/** Save the Gate's failure report for the Attempt about to start (gate-report.md); returns its absolute path, which the Worker is given. */
export function writeGateReport(ticket: string, attempt: number, text: string): string {
  return writeRunFile(ticket, `attempt-${attempt}/gate-report.md`, text);
}

/** Copy one regular file the branch changed into the red-on-base checkout (`runs/<ticket>/base-attempt-<n>`), at the same relative path; false, and nothing copied, when the path reaches a symlink or a non-regular file (regular-file.ts). */
export function copyIntoBaseCheckout(copy: string, checkout: string, rel: string): boolean {
  if (!reachableWithoutLinks(copy, rel, true) || !reachableWithoutLinks(checkout, rel, false)) return false;
  mkdirSync(dirname(join(checkout, rel)), { recursive: true });
  copyFileSync(join(copy, rel), join(checkout, rel));
  return true;
}

/** Remove the `delivery-*` folders under an Attempt's records that a stopped delivery left behind. */
export function removeDeliveryLeftovers(records: string): void {
  for (const name of existsSync(records) ? readdirSync(records) : []) if (name.startsWith("delivery-")) rmSync(join(records, name), { recursive: true, force: true });
}

/** Remove a path the Runner made and nothing else refers to, never following a link inside it: a red-on-base or before checkout (a clone of its own), a delivery folder (makeDeliveryFolder), a delivered or closed Ticket's copy (ticket 10: its PR is open and its branch is on the remote; `guild ticket close`), or a leftover before.json or before/ in an Evidence folder (ticket 12). */
export function removeRunnerPath(checkout: string): void {
  rmSync(checkout, { recursive: true, force: true });
}

/** A fresh, empty folder under an Attempt's records for the one file a boxed delivery step writes (the bundle of the Ticket's branch); its name is unpredictable, so a link planted earlier in `records` cannot stand in for it. */
export function makeDeliveryFolder(records: string): string {
  mkdirSync(records, { recursive: true });
  return mkdtempSync(join(records, "delivery-"));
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

/** Write a piece of a log as it arrives (the fd from openLogIn or openVerifyLog). */
export function appendLog(fd: number, text: string): void {
  writeSync(fd, text);
}

/** Write a log's last piece, if any, then close its fd. */
export function closeLog(fd: number, tail = ""): void {
  if (tail !== "") writeSync(fd, tail);
  closeSync(fd);
}

/** Lifecycle event kinds emitted to `state/events.jsonl` for Coordinator and Chief of Staff consumers (Step 4.3, Spec 0011). */
export type LifecycleEventKind = "Ready" | "Blocked" | "Done";

/** Structured NDJSON lifecycle event written to `state/events.jsonl`. */
export type LifecycleEvent = {
  schemaVersion: 1;
  at: string;
  event: LifecycleEventKind;
  ticket: string;
  project: string;
  pr?: string;
  reason?: string;
};

/** Append one structured NDJSON lifecycle event to `state/events.jsonl`. */
export function appendLifecycleEvent(event: LifecycleEvent): void {
  mkdirSync(stateDir(), { recursive: true });
  appendFileSync(join(stateDir(), "events.jsonl"), JSON.stringify(event) + "\n");
}

/** Read all valid NDJSON lifecycle events from `state/events.jsonl`. */
export function readLifecycleEvents(): LifecycleEvent[] {
  const text = readText(join(stateDir(), "events.jsonl"));
  if (text === undefined) return [];
  const out: LifecycleEvent[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      out.push(JSON.parse(trimmed) as LifecycleEvent);
    } catch {
      continue;
    }
  }
  return out;
}

/** Append one finished Ticket to the outcome log, and emit `Done` when a PR lands. */
export function appendOutcome(outcome: Outcome | LandedOutcome): void {
  mkdirSync(stateDir(), { recursive: true });
  appendFileSync(join(stateDir(), "outcomes.jsonl"), JSON.stringify(outcome) + "\n");
  if (outcome.state === "landed") {
    appendLifecycleEvent({ schemaVersion: 1, at: outcome.at, event: "Done", ticket: outcome.ticket, project: outcome.project, pr: outcome.pr, reason: "PR merged" });
  }
}

/** Take the Verifier queue's lock: true when this call created lock file (its whole content at once, see claimFile). */
export function createVerifierLock(lock: VerifierLock): boolean {
  return claimFile(lockFile(), JSON.stringify(lock) + "\n");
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

const RETRY_MUST_FIX = "retry-must-fix.json";

/** Extract open must-fix findings from a failed `review.json`, or undefined when absent, unreadable, passed, or empty. */
function openMustFixOf(reviewFile: string): string[] | undefined {
  const text = readText(reviewFile);
  if (text === undefined) return undefined;
  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
  const data = asObject(raw);
  if (data?.passed !== false || !Array.isArray(data.rounds)) return undefined;
  const last = asObject(data.rounds.at(-1));
  const mustFix = last?.mustFix;
  if (!Array.isArray(mustFix)) return undefined;
  const findings = mustFix.filter((item): item is string => typeof item === "string" && item.trim() !== "");
  return findings.length > 0 ? findings : undefined;
}

/**
 * Move every attempt-<n>, review-<n> and review.json of `ticket` into a new previous-<timestamp> folder under it,
 * for `guild ticket retry` (the old Evidence stays; stale cloud-stop.txt and review records are not read as the new try's).
 * Before archiving, saves any open must-fix findings from a failed review.json to retry-must-fix.json.
 * Returns that folder, or undefined when there was nothing to move.
 */
export function moveAttemptsAside(ticket: string, now: Date = new Date()): string | undefined {
  const runDir = join(stateDir(), "runs", ticket);
  if (!existsSync(runDir)) return undefined;
  const entries = readdirSync(runDir).filter((n) => /^attempt-\d+$/.test(n) || /^review-\d+$/.test(n) || n === "review.json");
  if (entries.length === 0) return undefined;
  const findings = openMustFixOf(join(runDir, "review.json"));
  if (findings !== undefined) writeRunFile(ticket, RETRY_MUST_FIX, JSON.stringify(findings) + "\n");
  const dest = join(runDir, `previous-${now.toISOString().replace(/[:.]/g, "-")}`);
  mkdirSync(dest, { recursive: true });
  for (const name of entries) renameSync(join(runDir, name), join(dest, name));
  return dest;
}

/** Read and delete `runs/<ticket>/retry-must-fix.json` when present; returns its string array, or undefined. */
export function consumeRetryMustFix(ticket: string): string[] | undefined {
  const file = join(stateDir(), "runs", ticket, RETRY_MUST_FIX);
  const text = readText(file);
  if (text === undefined) return undefined;
  rmSync(file, { force: true });
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed)) return undefined;
    const findings = parsed.filter((item): item is string => typeof item === "string" && item.trim() !== "");
    return findings.length > 0 ? findings : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Move `src` to `dst` by renaming, creating `dst` parent directory if needed (IB.3).
 * Used when moving installed folders into the store or atomically publishing a completed install store.
 */
export function moveInstallFolder(src: string, dst: string): void {
  mkdirSync(dirname(dst), { recursive: true });
  renameSync(src, dst);
}

/**
 * Claim `file` exclusively with `text` (claimFile); true when this call created it, false if it already exists (IB.3).
 */
export function claimFileExclusive(file: string, text: string): boolean {
  return claimFile(file, text);
}

/** Per-PR CI watch state persisted in `$GUILD_STATE/ci-watch.json`. */
export type CiWatchEntry = {
  notifiedGreenSha?: string;
  lastHandledFailSha?: string;
  lastHandledInfraSha?: string;
  pendingCiReview?: boolean;
  reviewedSince?: string;
  priorMustFix?: string[];
  fixCount: number;
};

export type CiWatchState = Record<string, CiWatchEntry>;

const ciWatchFile = () => join(stateDir(), "ci-watch.json");

/** Read `$GUILD_STATE/ci-watch.json`, returning `{}` when missing or unparseable. */
export function readCiWatch(): CiWatchState {
  const text = readText(ciWatchFile());
  if (text === undefined) return {};
  try {
    const parsed = asObject(JSON.parse(text) as unknown);
    if (!parsed) return {};
    const out: CiWatchState = {};
    for (const [url, raw] of Object.entries(parsed)) {
      const obj = asObject(raw);
      if (!obj) continue;
      const fixCount = typeof obj.fixCount === "number" ? obj.fixCount : 0;
      const entry: CiWatchEntry = { fixCount };
      if (typeof obj.notifiedGreenSha === "string") entry.notifiedGreenSha = obj.notifiedGreenSha;
      if (typeof obj.lastHandledFailSha === "string") entry.lastHandledFailSha = obj.lastHandledFailSha;
      if (typeof obj.lastHandledInfraSha === "string") entry.lastHandledInfraSha = obj.lastHandledInfraSha;
      if (typeof obj.pendingCiReview === "boolean") entry.pendingCiReview = obj.pendingCiReview;
      if (typeof obj.reviewedSince === "string") entry.reviewedSince = obj.reviewedSince;
      if (Array.isArray(obj.priorMustFix) && obj.priorMustFix.every((x) => typeof x === "string")) entry.priorMustFix = obj.priorMustFix;
      out[url] = entry;
    }
    return out;
  } catch {
    return {};
  }
}

/** Atomically write `$GUILD_STATE/ci-watch.json`. */
export function writeCiWatch(state: CiWatchState): void {
  replaceFile(ciWatchFile(), JSON.stringify(state, null, 2) + "\n");
}

