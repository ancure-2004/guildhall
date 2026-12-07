/**
 * The Gate after a Worker exits (ADR 0007; docs/tickets/day-3 tickets 04, 05, 06 and 07), cheapest
 * step first: the scope check on what the Worker left, the no-switching-checks-off check
 * (gate/switched-off.ts), then, inside the Verifier queue (owned here), the Seam steps
 * (gate/seams.ts: Seam tests on the branch, then red-on-base when the Ticket says so) and the Project's
 * ./verify in the Attempt's Evidence folder. In the queue, before the lint and again before each ./verify run, the Gate puts the installed tools back
 * (gate/reinstall.ts: installed files cleared, setup run again). A Verifier that could not run (exit 2, any exit but 0 and 1,
 * or a signal) is re-run once with no new Worker. The result says whether the Attempt passed, failed (the
 * Runner starts a fresh Worker, unless it was the last) or Blocked the Ticket. This module writes no records:
 * the Verifier log and Verifier queue lock go through runner/state.ts.
 */
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { judgeChangedFiles, type GateRequest } from "./gate.ts";
import { changesBetween, copyChanges, type CopyChanges } from "../copy-changes.ts";
import { newHome, stepCaches, type StepHomes } from "../runner/home.ts";
import { findSwitchedOffChecks } from "./switched-off.ts";
import { judgeSeams, RED_STEP, type SeamStep } from "./seams.ts";
import { runBeforeRun } from "./before.ts";
import { reinstall } from "./reinstall.ts";
import { installStoreBinds } from "../installs.ts";
import { boxBinary, boxMissingMessage, boxedCommand, gateBinds, type Bind } from "../sandbox.ts";
import {
  appendLog,
  breakStaleVerifierLock,
  closeLog,
  createVerifierLock,
  openVerifyLog,
  releaseVerifierLock,
  writeRunnerLive,
  type RunnerLive,
  type VerifierLock,
} from "../runner/state.ts";
import { exec, gateStepTimeoutMs, howItEnded, inheritedEnv, reasonTail, type Exec } from "../runner/steps.ts";

/** The step a scope or lint refusal fails an Attempt at. */
export const SCOPE_STEP = "allowed files and lint";

/** The step a suppression, skipped test or lint config change fails an Attempt at. */
export const SWITCHED_OFF_STEP = "no switching checks off";

/** The step an Attempt fails at when a Gate step rewrote the Ticket's files (a Seam test, lint or ./verify, which run with the copy writable). */
export const TAMPER_STEP = "Gate steps changed files";

/** The step a Verifier exit 1 fails an Attempt at. */
export const VERIFIER_STEP = "Verifier";

/** The line the Gate report adds when the Verifier fails after the Seam tests passed. */
export const SEAM_NOTE = "The Seam tests pass but the Verifier fails, so the bug is between the Seam and the screen.";

/** A failed Attempt: the step it failed at, the reason in one line, the output of the command that failed when one ran, and a note for the report. */
export type Failure = { step: string; reason: string; output?: string; note?: string };

/** How the Gate ended one Attempt: passed (with what it checked, `changes`, for delivery to compare the pushed branch with), failed (the next Attempt follows), or Blocked the Ticket. */
export type GateResult = { kind: "passed"; changes?: CopyChanges } | { kind: "failed"; failure: Failure } | { kind: "blocked"; reason: string };

/** What the Gate needs of one Attempt: the Ticket and its Project, its Role, the Ticket's copy, the base commit, the Attempt's Evidence and records folders, and its Seam tests and red-on-base. */
export type GateInput = {
  ticket: string;
  project: string;
  /** The Project's Master copy, the only place git runs outside the box (git-safe.ts) and where the base tree is read. */
  projectDir: string;
  /** Where the Ticket's boxed steps get a fresh HOME each, and their shared cache (runner/home.ts). */
  homes: StepHomes;
  /** The Project's lint command as the Runner read it at the base commit (gate/base-config.ts); undefined when the base has none. */
  lint: string[] | undefined;
  role: string;
  /** The Ticket's copy of the Project (a clone of its own, ticket 16). */
  copy: string;
  base: string;
  evidence: string;
  records: string;
  seamTests: string[];
  redOnBase: boolean;
  /** `visual: yes`: a base run of the Verifier keeps before screenshots after the branch passes (gate/before.ts). */
  visual: boolean;
};

/** The Gate report's Verifier output: its last lines, and at most this many characters (8 KB of ASCII). */
const REPORT_LINES = 60;
const REPORT_CHARS = 8 * 1024;

/** How often a waiting Ticket looks at the Verifier queue lock again. */
const QUEUE_POLL_MS = 200;

/** Default Verifier queue timeout (30 minutes), overridable via GUILD_QUEUE_TIMEOUT_MS. */
const DEFAULT_QUEUE_TIMEOUT_MS = 30 * 60 * 1000;

function queueTimeoutMs(): number {
  const raw = process.env.GUILD_QUEUE_TIMEOUT_MS;
  if (raw !== undefined && /^\d+$/.test(raw)) {
    const parsed = Number(raw);
    if (parsed > 0) return parsed;
  }
  return DEFAULT_QUEUE_TIMEOUT_MS;
}

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/**
 * Wait for the Verifier queue for `ticket`, then resolve with the release function the Gate calls when its
 * Project-code steps are over, or a blocked GateResult if `queueTimeoutMs()` is exceeded. While the Ticket waits it is in `live.waiting`.
 */
async function enterVerifierQueue(ticket: string, live: RunnerLive): Promise<(() => void) | GateResult> {
  const lock: VerifierLock = { pid: process.pid, ticket, since: new Date().toISOString() };
  const timeoutMs = queueTimeoutMs();
  const startedAt = Date.now();
  let waiting = false;
  while (!createVerifierLock(lock)) {
    if (Date.now() - startedAt >= timeoutMs) {
      if (waiting) {
        live.waiting = live.waiting.filter((t) => t !== ticket);
        writeRunnerLive(live);
      }
      return { kind: "blocked", reason: `Verifier queue timeout after ${timeoutMs}ms waiting for lock` };
    }
    if (!waiting) {
      waiting = true;
      live.waiting.push(ticket);
      writeRunnerLive(live);
    }
    breakStaleVerifierLock();
    await sleep(QUEUE_POLL_MS);
  }
  if (waiting) {
    live.waiting = live.waiting.filter((t) => t !== ticket);
    writeRunnerLive(live);
  }
  return () => releaseVerifierLock(lock);
}

/** A run that could not run: not exit 0 (passed) and not exit 1 (the Verifier ran and failed), or a signal. */
function couldNotRun(e: Exec): boolean {
  return e.status !== 0 && e.status !== 1;
}

/** Run ./verify once in the Ticket's copy (`guild project check` runs it in its clone too), inside bwrap with the Gate run's binds and the Evidence folder (the only step that may write it); its output streams to the Attempt's verify.log (a header, then a line with how it ended), and its exit code goes to `exits`. */
export async function verify(input: Pick<GateInput, "project" | "copy" | "base" | "evidence" | "homes">, binds: Bind[], exits: number[], runNumber: number): Promise<Exec> {
  const log = openVerifyLog(input.evidence, runNumber);
  const store = installStoreBinds(input.project, input.copy);
  const boxed = boxedCommand([join(input.copy, "verify")], [...binds, { source: input.evidence }], input.copy, {
    ...inheritedEnv(),
    ...(store?.env ?? {}),
    VERIFY_BASE: input.base,
    VERIFY_EVIDENCE_DIR: `${input.evidence}/`,
  }, { home: newHome(input.homes), ...stepCaches(input.homes) });
  const e = await exec(boxed.file, boxed.args, input.copy, boxed.env, { log: (text) => appendLog(log, text), detached: true, timeoutMs: gateStepTimeoutMs() });
  closeLog(log, `\n== Verifier run ${runNumber} (${howItEnded(e)}) ==\n`);
  exits.push(e.status ?? -1);
  return e;
}

/**
 * Judge one Attempt's checkout, cheapest step first. `exits` collects every Verifier exit code
 * in order, re-runs included; `say` prints each Verifier step as it happens; `live` tracks waiting
 * Tickets in the Verifier queue taken before any step that runs Project code.
 */
export async function runGate(input: GateInput, exits: number[], say: (line: string) => void, live: RunnerLive): Promise<GateResult> {
  if (input.lint !== undefined && boxBinary() === undefined) return { kind: "blocked", reason: boxMissingMessage() };
  const store = installStoreBinds(input.project, input.copy);
  const binds = [...gateBinds(input.copy, input.records), ...(store?.binds ?? [])];
  const lint = input.lint === undefined ? "none" : { command: input.lint, box: { binds, home: newHome(input.homes), cache: input.homes.cache } };
  const changes = copyChanges(input.projectDir, input.copy, input.base);
  if (changes === undefined) return { kind: "blocked", reason: `the Gate could not list what the Worker changed in ${input.copy} since ${input.base}; nothing passes` };
  const scoped = judge(input, "none", changes.files);
  if (scoped !== undefined) return scoped;
  const switched = findSwitchedOffChecks(changes, input.role);
  if (switched !== undefined) return { kind: "failed", failure: { step: SWITCHED_OFF_STEP, reason: switched } };

  const entered = await enterVerifierQueue(input.ticket, live);
  if (typeof entered !== "function") return entered;
  const release = entered;
  try {
    const blocked = await reinstallOrBlock(input, say);
    if (blocked !== undefined) return blocked;
    const linted = input.lint === undefined ? undefined : judge(input, lint, changes.files);
    if (linted !== undefined) return linted;
    const baseline = copyChanges(input.projectDir, input.copy, input.base);
    if (baseline === undefined) return { kind: "blocked", reason: `the Gate could not list what the Worker changed in ${input.copy} after setup; nothing passes` };
    const result = await projectSteps(input, baseline, binds, exits, say);
    return result.kind === "passed" ? unchangedSince(input, changes) : result;
  } finally {
    release();
  }
}

/** The scope check (and, given a lint command, the lint) on the changed files: a failed or Blocked result, or undefined when they pass. */
function judge(input: GateInput, lint: GateRequest["lint"], files: string[]): GateResult | undefined {
  const verdict = judgeChangedFiles({ ticket: input.ticket, role: input.role, projectDir: input.copy, base: input.base, lint }, input.copy, files);
  if (verdict.status === "not checked") return { kind: "blocked", reason: verdict.reason };
  if (verdict.status === "refused") return { kind: "failed", failure: { step: SCOPE_STEP, reason: verdict.reason } };
  return undefined;
}

/** Put the installed tools back (gate/reinstall.ts); a Block when that fails, undefined when it passed or the Project has no setup. */
async function reinstallOrBlock(input: GateInput, say: (line: string) => void): Promise<GateResult | undefined> {
  const failure = await reinstall({ project: input.project, master: input.projectDir, copy: input.copy, base: input.base, role: input.role, homes: input.homes, say });
  return failure === undefined ? undefined : { kind: "blocked", reason: failure };
}

/**
 * A passing Attempt, once more: the Ticket's copy was writable for the lint, the Seam tests and ./verify, so what the Gate judged
 * first may have been rewritten since (a Seam test turning ./verify into `exit 0`, a file outside the Role). The copy is read
 * again after the last step; any path whose fingerprint differs fails the Attempt.
 */
function unchangedSince(input: GateInput, before: CopyChanges): GateResult {
  const after = copyChanges(input.projectDir, input.copy, input.base);
  if (after === undefined) return { kind: "blocked", reason: `the Gate could not list what the Worker changed in ${input.copy} after its last step; nothing passes` };
  const moved = changesBetween(before, after);
  if (moved.length === 0) return { kind: "passed", changes: before };
  return { kind: "failed", failure: { step: TAMPER_STEP, reason: `a Gate step changed the Ticket's files: ${moved.slice(0, 10).join(", ")}${moved.length > 10 ? `, and ${moved.length - 10} more` : ""}` } };
}

/** Why the Seam steps cannot be trusted: they changed a file the Ticket's copy tracks or adds (a lockfile or manifest setup reads, a script), against the list taken before them; undefined when nothing moved. */
function seamsChangedFiles(input: GateInput, before: CopyChanges): string | undefined {
  const after = copyChanges(input.projectDir, input.copy, input.base);
  if (after === undefined) return `the Gate could not list what the Worker changed in ${input.copy} after the Seam steps; nothing passes`;
  const moved = changesBetween(before, after);
  return moved.length === 0 ? undefined : `a Seam step changed the Ticket's files: ${moved.slice(0, 10).join(", ")}${moved.length > 10 ? `, and ${moved.length - 10} more` : ""}`;
}

/** The steps that run Project code, held inside the Verifier queue, each inside the Box: the Seam steps, then ./verify. */
async function projectSteps(input: GateInput, baseline: CopyChanges, binds: Bind[], exits: number[], say: (line: string) => void): Promise<GateResult> {
  if (boxBinary() === undefined) return { kind: "blocked", reason: boxMissingMessage() };
  if (!existsSync(join(input.copy, "verify"))) return { kind: "blocked", reason: "the Project has no ./verify" };
  mkdirSync(input.evidence, { recursive: true });
  const seams: SeamStep = await judgeSeams({ project: input.project, master: input.projectDir, copy: input.copy, base: input.base, changed: baseline.files, records: input.records, homes: input.homes, binds, seamTests: input.seamTests, redOnBase: input.redOnBase });
  if (seams.status === "blocked") return { kind: "blocked", reason: seams.reason };
  if (seams.status === "failed") return { kind: "failed", failure: { step: seams.step, reason: seams.reason, output: seams.output } };

  const moved = seamsChangedFiles(input, baseline);
  if (moved !== undefined) return { kind: "failed", failure: { step: TAMPER_STEP, reason: moved } };
  const blocked = await reinstallOrBlock(input, say);
  if (blocked !== undefined) return blocked;
  let result = await verify(input, binds, exits, 1);
  say(`Verifier ${howItEnded(result)}${couldNotRun(result) ? ", re-running once" : ""}`);
  if (couldNotRun(result)) {
    const rerunBlocked = await reinstallOrBlock(input, say);
    if (rerunBlocked !== undefined) return rerunBlocked;
    result = await verify(input, binds, exits, 2);
    say(`Verifier ${howItEnded(result)}`);
    if (couldNotRun(result)) {
      return { kind: "blocked", reason: `the Verifier could not run twice [${howItEnded(result)}]: ${reasonTail(result.output)}` };
    }
  }
  if (result.status === 0) {
    if (input.visual) {
      const before = await runBeforeRun({ project: input.project, master: input.projectDir, base: input.base, evidence: input.evidence, records: input.records, homes: input.homes, say });
      if (before !== undefined) return { kind: "blocked", reason: before };
    }
    return { kind: "passed" };
  }
  const failure: Failure = { step: VERIFIER_STEP, reason: howItEnded(result), output: result.output };
  if (verifierFailedAfterSeams(failure, input.seamTests)) failure.note = SEAM_NOTE;
  return { kind: "failed", failure };
}

/**
 * The Gate report a fresh Worker is given after Attempt `failedAttempt` failed: which step, the
 * reason, and for the Verifier its last lines (at most 8 KB), for the Adapter to put in the prompt.
 */
export function gateReport(ticket: string, failedAttempt: number, failure: Failure): string {
  const lines = [
    `# Gate report: ${ticket}`,
    "",
    `Attempt ${failedAttempt} failed at the Gate.`,
    `Step: ${failure.step}`,
    `Reason: ${failure.reason}`,
  ];
  if (failure.note !== undefined) lines.push(failure.note);
  if (failure.output !== undefined) {
    const tail = failure.output.split("\n").slice(-REPORT_LINES).join("\n").slice(-REPORT_CHARS).replace(/\n+$/, "");
    const maxRun = Math.max(2, ...(tail.match(/`+/g) ?? []).map((m) => m.length));
    const fence = "`".repeat(maxRun + 1);
    lines.push("", `## Output of ${failure.step} (last ${REPORT_LINES} lines)`, fence, tail, fence);
  }
  return lines.join("\n") + "\n";
}

/**
 * Whether a failed Attempt failed at the Verifier after the Ticket's Seam tests passed. The Seam
 * steps run before the Verifier, so a Verifier failure on a Ticket with Seam tests means they
 * passed. One condition for both the Gate report's note and the planning flag.
 */
export function verifierFailedAfterSeams(failure: Failure, seamTests: string[]): boolean {
  return failure.step === VERIFIER_STEP && seamTests.length > 0;
}

/**
 * Whether a failed Attempt was a planning miss (ticket 06): it failed at red-on-base, or at the
 * Verifier after the Seam tests passed (verifierFailedAfterSeams).
 */
export function planningMiss(failure: Failure, seamTests: string[]): boolean {
  return failure.step === RED_STEP || verifierFailedAfterSeams(failure, seamTests);
}

/** The one-line form of a failed Attempt for the Blocked reason and the console: "<step>: <reason>". */
export function failureLine(failure: Failure): string {
  return `${failure.step}: ${failure.reason}`;
}
