/**
 * The Gate after a Worker exits (ADR 0007; docs/tickets/day-3 tickets 04 and 05): the scope and
 * lint check on what the Worker left, the no-switching-checks-off check (gate-switched-off.ts),
 * then the Project's ./verify in the Attempt's Evidence folder.
 * A Verifier that could not run (exit 2, any exit but 0 and 1, or a signal) is re-run once
 * with no new Worker. The result says whether the Attempt passed, failed (the Runner starts a
 * fresh Worker, unless it was the last) or Blocked the Ticket. This module writes no records:
 * the Verifier log goes through runner-state.ts.
 */
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { judgeCheckout } from "./gate.ts";
import { findSwitchedOffChecks } from "./gate-switched-off.ts";
import { writeVerifyLog } from "./runner-state.ts";
import { exec, howItEnded, inheritedEnv, type Exec } from "./runner-steps.ts";

/** The step a scope or lint refusal fails an Attempt at. */
export const SCOPE_STEP = "allowed files and lint";

/** The step a suppression, skipped test or lint config change fails an Attempt at. */
export const SWITCHED_OFF_STEP = "no switching checks off";

/** The step a Verifier exit 1 fails an Attempt at. */
export const VERIFIER_STEP = "Verifier";

/** A failed Attempt: the step it failed at, the reason in one line, and the Verifier's output when it ran. */
export type Failure = { step: string; reason: string; output?: string };

/** How the Gate ended one Attempt: passed, failed (the next Attempt follows), or Blocked the Ticket. */
export type GateResult = { kind: "passed" } | { kind: "failed"; failure: Failure } | { kind: "blocked"; reason: string };

/** What the Gate needs of one Attempt: the Ticket, its Role, the worktree, the base commit, and the Attempt's Evidence folder. */
export type GateInput = { ticket: string; role: string; worktree: string; base: string; evidence: string };

/** The Verifier's last lines a Blocked reason quotes, and how many characters it may take. */
const REASON_LINES = 5;
const REASON_CHARS = 300;

/** The Gate report's Verifier output: its last lines, and at most this many characters (8 KB of ASCII). */
const REPORT_LINES = 60;
const REPORT_CHARS = 8 * 1024;

/** A run that could not run: not exit 0 (passed) and not exit 1 (the Verifier ran and failed), or a signal. */
function couldNotRun(e: Exec): boolean {
  return e.status !== 0 && e.status !== 1;
}

/** The last `count` non-empty lines of `text`, joined on one line; "no output" when there are none. */
function lastLines(text: string, count: number): string {
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l !== "");
  if (lines.length === 0) return "no output";
  return lines.slice(-count).join(" / ");
}

/** Run ./verify once in the worktree; its output goes to the Attempt's verify.log under a header, and its exit code to `exits`. */
function verify(input: GateInput, exits: number[], runNumber: number): Exec {
  const e = exec(join(input.worktree, "verify"), [], input.worktree, {
    ...inheritedEnv(),
    VERIFY_BASE: input.base,
    VERIFY_EVIDENCE_DIR: `${input.evidence}/`,
  });
  writeVerifyLog(input.evidence, `== Verifier run ${runNumber} (${howItEnded(e)}) ==\n${e.output}`);
  exits.push(e.status ?? -1);
  return e;
}

/**
 * Judge one Attempt's checkout, cheapest step first. `exits` collects every Verifier exit code
 * in order, re-runs included; `say` prints each Verifier step as it happens.
 */
export function runGate(input: GateInput, exits: number[], say: (line: string) => void): GateResult {
  const verdict = judgeCheckout({ ticket: input.ticket, role: input.role, projectDir: input.worktree, base: input.base });
  if (verdict.status === "not checked") return { kind: "blocked", reason: verdict.reason };
  if (verdict.status === "refused") return { kind: "failed", failure: { step: SCOPE_STEP, reason: verdict.reason } };
  const switched = findSwitchedOffChecks(input.worktree, input.base, input.role);
  if (switched !== undefined) return { kind: "failed", failure: { step: SWITCHED_OFF_STEP, reason: switched } };
  if (!existsSync(join(input.worktree, "verify"))) return { kind: "blocked", reason: "the Project has no ./verify" };

  mkdirSync(input.evidence, { recursive: true });
  let result = verify(input, exits, 1);
  say(`Verifier ${howItEnded(result)}${couldNotRun(result) ? ", re-running once" : ""}`);
  if (couldNotRun(result)) {
    result = verify(input, exits, 2);
    say(`Verifier ${howItEnded(result)}`);
    if (couldNotRun(result)) {
      return { kind: "blocked", reason: `the Verifier could not run twice [${howItEnded(result)}]: ${lastLines(result.output, REASON_LINES).slice(0, REASON_CHARS)}` };
    }
  }
  if (result.status === 0) return { kind: "passed" };
  return { kind: "failed", failure: { step: VERIFIER_STEP, reason: howItEnded(result), output: result.output } };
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
  if (failure.output !== undefined) {
    const tail = failure.output.split("\n").slice(-REPORT_LINES).join("\n").slice(-REPORT_CHARS);
    lines.push("", `## Verifier output (last ${REPORT_LINES} lines)`, "```", tail.replace(/\n+$/, ""), "```");
  }
  return lines.join("\n") + "\n";
}

/** The one-line form of a failed Attempt for the Blocked reason and the console: "<step>: <reason>". */
export function failureLine(failure: Failure): string {
  return `${failure.step}: ${failure.reason}`;
}
