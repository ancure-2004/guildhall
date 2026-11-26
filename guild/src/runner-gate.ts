/**
 * The Gate after a Worker exits (ADR 0007; docs/tickets/day-3 tickets 04, 05, 06 and 07), cheapest
 * step first: the scope and lint check on what the Worker left, the no-switching-checks-off check
 * (gate-switched-off.ts), then, inside the Verifier queue (runner-queue.ts), the Seam steps
 * (gate-seams.ts: Seam tests on the branch, then red-on-base when the Ticket says so) and the Project's
 * ./verify in the Attempt's Evidence folder. A Verifier that could not run (exit 2, any exit but 0 and 1,
 * or a signal) is re-run once with no new Worker. The result says whether the Attempt passed, failed (the
 * Runner starts a fresh Worker, unless it was the last) or Blocked the Ticket. This module writes no records:
 * the Verifier log goes through runner-state.ts.
 */
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { judgeCheckout } from "./gate.ts";
import { trustedGitDir } from "./git-safe.ts";
import { newHome, type StepHomes } from "./runner-home.ts";
import { findSwitchedOffChecks } from "./gate-switched-off.ts";
import { judgeSeams, RED_STEP, type SeamStep } from "./gate-seams.ts";
import { bwrapBinary, BWRAP_MISSING, boxedCommand, gateBinds, type Bind } from "./sandbox.ts";
import { appendLog, closeLog, openVerifyLog } from "./runner-state.ts";
import { exec, gateStepTimeoutMs, howItEnded, inheritedEnv, reasonTail, type Exec } from "./runner-steps.ts";

/** The step a scope or lint refusal fails an Attempt at. */
export const SCOPE_STEP = "allowed files and lint";

/** The step a suppression, skipped test or lint config change fails an Attempt at. */
export const SWITCHED_OFF_STEP = "no switching checks off";

/** The step a Verifier exit 1 fails an Attempt at. */
export const VERIFIER_STEP = "Verifier";

/** The line the Gate report adds when the Verifier fails after the Seam tests passed. */
export const SEAM_NOTE = "The Seam tests pass but the Verifier fails, so the bug is between the Seam and the screen.";

/** A failed Attempt: the step it failed at, the reason in one line, the output of the command that failed when one ran, and a note for the report. */
export type Failure = { step: string; reason: string; output?: string; note?: string };

/** How the Gate ended one Attempt: passed, failed (the next Attempt follows), or Blocked the Ticket. */
export type GateResult = { kind: "passed" } | { kind: "failed"; failure: Failure } | { kind: "blocked"; reason: string };

/** What the Gate needs of one Attempt: the Ticket and its Project, its Role, the worktree, the base commit, the Attempt's Evidence and records folders, and its Seam tests and red-on-base. */
export type GateInput = {
  ticket: string;
  project: string;
  /** The Project's main clone, whose git folder every git call outside the box is checked against (git-safe.ts). */
  projectDir: string;
  /** Where the Ticket's boxed steps get a fresh HOME each, and their shared cache (runner-home.ts). */
  homes: StepHomes;
  /** The Project's lint command as the Runner read it at the base commit (runner-lint.ts); undefined when the base has none. */
  lint: string[] | undefined;
  role: string;
  worktree: string;
  base: string;
  evidence: string;
  records: string;
  seamTests: string[];
  redOnBase: boolean;
};

/** The Gate report's Verifier output: its last lines, and at most this many characters (8 KB of ASCII). */
const REPORT_LINES = 60;
const REPORT_CHARS = 8 * 1024;

/** A run that could not run: not exit 0 (passed) and not exit 1 (the Verifier ran and failed), or a signal. */
function couldNotRun(e: Exec): boolean {
  return e.status !== 0 && e.status !== 1;
}

/** Run ./verify once in the worktree, inside bwrap with the Gate run's binds and the Evidence folder (the only step that may write it); its output streams to the Attempt's verify.log (a header, then a line with how it ended), and its exit code goes to `exits`. */
async function verify(input: GateInput, binds: Bind[], exits: number[], runNumber: number): Promise<Exec> {
  const log = openVerifyLog(input.evidence, runNumber);
  const boxed = boxedCommand([join(input.worktree, "verify")], [...binds, { source: input.evidence }], input.worktree, {
    ...inheritedEnv(),
    VERIFY_BASE: input.base,
    VERIFY_EVIDENCE_DIR: `${input.evidence}/`,
  }, { home: newHome(input.homes), cache: input.homes.cache });
  const e = await exec(boxed.file, boxed.args, input.worktree, boxed.env, { log: (text) => appendLog(log, text), detached: true, timeoutMs: gateStepTimeoutMs() });
  closeLog(log, `\n== Verifier run ${runNumber} (${howItEnded(e)}) ==\n`);
  exits.push(e.status ?? -1);
  return e;
}

/**
 * Judge one Attempt's checkout, cheapest step first. `exits` collects every Verifier exit code
 * in order, re-runs included; `say` prints each Verifier step as it happens; `waitForVerifier` waits for
 * the Verifier queue and resolves with its release, taken before any step that runs Project code.
 */
export async function runGate(input: GateInput, exits: number[], say: (line: string) => void, waitForVerifier: () => Promise<() => void>): Promise<GateResult> {
  const trusted = trustedGitDir(input.projectDir);
  if (trusted === undefined) return { kind: "blocked", reason: `${input.projectDir}/.git is not a folder, so the Gate cannot tell which git folder is the Project's; nothing passes` };
  if (input.lint !== undefined && bwrapBinary() === undefined) return { kind: "blocked", reason: BWRAP_MISSING };
  const project = gateBinds(input.worktree, input.records, trusted);
  if ("refused" in project) return { kind: "blocked", reason: `${project.refused}; nothing passes` };
  const lint = input.lint === undefined ? "none" : { command: input.lint, box: { binds: project.binds, home: newHome(input.homes), cache: input.homes.cache } };
  const verdict = judgeCheckout({ ticket: input.ticket, role: input.role, projectDir: input.worktree, base: input.base, trustedGitDir: trusted, lint });
  if (verdict.status === "not checked") return { kind: "blocked", reason: verdict.reason };
  if (verdict.status === "refused") return { kind: "failed", failure: { step: SCOPE_STEP, reason: verdict.reason } };
  const switched = findSwitchedOffChecks(input.worktree, input.base, input.role, trusted);
  if (switched !== undefined) return { kind: "failed", failure: { step: SWITCHED_OFF_STEP, reason: switched } };

  const release = await waitForVerifier();
  try {
    return await projectSteps(input, trusted, project.binds, exits, say);
  } finally {
    release();
  }
}

/** The steps that run Project code, held inside the Verifier queue, each inside bwrap: the Seam steps, then ./verify. */
async function projectSteps(input: GateInput, trusted: string, binds: Bind[], exits: number[], say: (line: string) => void): Promise<GateResult> {
  if (bwrapBinary() === undefined) return { kind: "blocked", reason: BWRAP_MISSING };
  mkdirSync(input.evidence, { recursive: true });
  const seams: SeamStep = await judgeSeams({ project: input.project, worktree: input.worktree, base: input.base, records: input.records, trusted, homes: input.homes, binds, seamTests: input.seamTests, redOnBase: input.redOnBase });
  if (seams.status === "blocked") return { kind: "blocked", reason: seams.reason };
  if (seams.status === "failed") return { kind: "failed", failure: { step: seams.step, reason: seams.reason, output: seams.output } };
  if (!existsSync(join(input.worktree, "verify"))) return { kind: "blocked", reason: "the Project has no ./verify" };

  let result = await verify(input, binds, exits, 1);
  say(`Verifier ${howItEnded(result)}${couldNotRun(result) ? ", re-running once" : ""}`);
  if (couldNotRun(result)) {
    result = await verify(input, binds, exits, 2);
    say(`Verifier ${howItEnded(result)}`);
    if (couldNotRun(result)) {
      return { kind: "blocked", reason: `the Verifier could not run twice [${howItEnded(result)}]: ${reasonTail(result.output)}` };
    }
  }
  if (result.status === 0) return { kind: "passed" };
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
    const tail = failure.output.split("\n").slice(-REPORT_LINES).join("\n").slice(-REPORT_CHARS);
    lines.push("", `## Output of ${failure.step} (last ${REPORT_LINES} lines)`, "```", tail.replace(/\n+$/, ""), "```");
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
