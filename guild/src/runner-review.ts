/**
 * The Reviewer step (day-4 ticket 09; roles/reviewer.md): after the Gate passes an Attempt, one Reviewer Worker runs in the Ticket's copy,
 * read-only inside the Box (adapters/agy/worker.ts binds the copy read-only; the Rail denies the Role every write), on config.reviewer.model.
 * It does not take the Verifier queue. It is given the Ticket, the base standards, the Project's coding standards, the diff from the base
 * (review-diff.ts, built from the Gate's trusted changed-files list) and the Builder's PR summary, in a folder under
 * `state/runs/<ticket>/review-<round>/` with its worker.log. Its fixed output is read by review-output.ts.
 * - No must-fix: the Ticket passes review.
 * - Must-fix in round 1: the Ticket goes back to a fresh Builder (an Attempt) with the list (GUILD_MUST_FIX), the Gate runs again, and
 *   round 2 is the last review. Must-fix in round 2 Blocks the Ticket with the findings; there is never a third review.
 * - Output that cannot be read, or a Reviewer that fails to run: Blocked "the Reviewer could not run".
 * `state/runs/<ticket>/review.json` keeps every round's findings, the Merge Danger, the check ideas and the PR summary for the
 * delivery step (ticket 10); the Ticket's header has no door yet, so the Ticket's door is two-way and the Reviewer may only tighten it.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { removeAgyCopies } from "../../adapters/agy/agy-state.ts";
import { configFile } from "./config.ts";
import { copyChanges } from "./copy-changes.ts";
import { interrupted, STOPPED_REASON } from "./process-group.ts";
import { reviewDiff } from "./review-diff.ts";
import { baselineText } from "./review-baseline.ts";
import { parsePrSummary, parseReview, REVIEW_TEMPLATE, stricterDoor, type Door, type MergeDanger } from "./review-output.ts";
import { raiseAlarmIfChanged, type Alarm } from "./runner-alarm.ts";
import { writeHooks } from "./runner-hooks.ts";
import { appendLog, closeLog, makeRunDir, openLogIn, writeRunFile } from "./runner-state.ts";
import { inheritedEnv } from "./runner-steps.ts";
import { runWorker } from "./runner-workers.ts";
import { loginDir, loginProblem } from "./runner-login.ts";
import { stateDir } from "./state.ts";
import { readTurns } from "./turn-budget.ts";

/** The Blocked reason's start when the Reviewer could not give a readable review. */
export const COULD_NOT_RUN = "the Reviewer could not run";

/** The Ticket's door until its header has one (ticket 10): the Reviewer may tighten it, never loosen it. */
const TICKET_DOOR: Door = "two-way";

/** What the outcome line records of the review: the Reviewer's model once one was started, and the must-fix count of each round read. */
export type ReviewLog = { model: string; mustFix: number[] };

/** One round in the Ticket's records. */
type Round = { round: number; attempt: number; mustFix: string[]; suggestions: string[]; mergeDanger: MergeDanger; checkIdeas: string[]; turns: number };

/** The Ticket's records for ticket 10 (review.json): the Reviewer's model, whether the last round passed, the door (never looser than the Ticket's), the Builder's PR summary, and every round. */
type Records = { ticket: string; model: string; passed: boolean; door: Door; prSummary: string; rounds: Round[] };

/** One Ticket's review so far: the round count, the outcome line's part, and the records. */
export type ReviewState = { round: number; log: ReviewLog; records: Records };

/** What one Gate-passed Attempt's review decided; `end` is how the Attempt's record ends. */
export type Verdict = { kind: "passed" } | { kind: "must-fix"; findings: string[] } | { kind: "blocked"; reason: string; end: string };

/** What the review of one Gate-passed Attempt needs. */
export type ReviewInput = {
  adapter: string;
  ticket: string;
  ticketFile: string;
  projectDir: string;
  copy: string;
  base: string;
  attempt: number;
  /** The Builder's worker.log of this Attempt (its PR summary is read from it), when it was kept. */
  builderLog: string | undefined;
  alarm: Alarm;
  say: (line: string) => void;
};

/** A new review state for one Ticket, on `model`. */
export function newReview(ticket: string, model: string): ReviewState {
  return { round: 0, log: { model: "", mustFix: [] }, records: { ticket, model, passed: false, door: TICKET_DOOR, prSummary: "", rounds: [] } };
}

/** The folder one round keeps its inputs, state and log in. */
function reviewDir(ticket: string, round: number): string {
  return join(stateDir(), "runs", ticket, `review-${round}`);
}

/** The must-fix list a fresh Builder is given (must-fix.md in its Attempt's folder); returns its path. */
export function writeMustFix(ticket: string, attempt: number, findings: string[]): string {
  const intro = "The Reviewer asks for these changes, and they are still open. Fix each one, commit, and say you are done. The Gate runs again, then one last review: a must-fix there Blocks the Ticket.";
  return writeRunFile(ticket, `attempt-${attempt}/must-fix.md`, ["# Reviewer must-fix list", "", intro, "", ...findings.map((f) => `- ${f}`), ""].join("\n"));
}

/** The Reviewer's Worker environment (the badges adapters/agy/worker.ts and the stub Adapter read). */
function reviewEnv(input: ReviewInput, model: string, round: number, dir: string): NodeJS.ProcessEnv {
  return {
    ...inheritedEnv(),
    GUILD_ROLE: "reviewer",
    GUILD_TICKET: input.ticket,
    GUILD_BASE: input.base,
    GUILD_PROJECT_DIR: input.copy,
    GUILD_TICKET_FILE: input.ticketFile,
    GUILD_MODEL: model,
    GUILD_STATE: join(dir, "state"),
    GUILD_RECORDS: dir,
    GUILD_REVIEW_DIR: dir,
    GUILD_REVIEW_ROUND: String(round),
    GUILD_ATTEMPT: String(input.attempt),
    GUILD_CONFIG: configFile(),
    GUILD_LOGIN_DIR: loginDir(),
  };
}

/** Write the Reviewer's inputs (the diff and the PR summary) into its folder; the reason it could not, or undefined. */
function writeInputs(input: ReviewInput, round: number, prSummary: string): string | undefined {
  const changes = copyChanges(input.projectDir, input.copy, input.base);
  const diff = changes === undefined ? undefined : reviewDiff(changes);
  if (diff === undefined) return "the diff from the base could not be listed";
  writeRunFile(input.ticket, `review-${round}/baseline.json`, baselineText(input.copy, changes?.files ?? []));
  writeRunFile(input.ticket, `review-${round}/template.md`, REVIEW_TEMPLATE);
  writeRunFile(input.ticket, `review-${round}/diff.patch`, diff === "" ? "(no file changed)\n" : diff);
  writeRunFile(input.ticket, `review-${round}/pr-summary.md`, prSummary === "" ? "(the Builder wrote no PR summary)\n" : `${prSummary}\n`);
  return undefined;
}

/** How one Reviewer run ended: its log's text, why it failed, or a stop (alarm, interrupt, hooks) that ends the Ticket. */
type Ran = { kind: "text"; text: string } | { kind: "failed"; why: string } | { kind: "stop"; verdict: Verdict };

/** Run the Reviewer Worker once in the Ticket's copy, its output streaming to worker.log. */
async function runReviewer(input: ReviewInput, state: ReviewState, dir: string): Promise<Ran> {
  const hooks = writeHooks(input.copy);
  if (hooks !== undefined) return { kind: "stop", verdict: { kind: "blocked", reason: `worker hooks: ${hooks}`, end: "gate blocked" } };
  const env = reviewEnv(input, state.records.model, state.round, dir);
  const logFile = join(dir, "worker.log");
  const fd = openLogIn(dir);
  const worker = await runWorker(input.adapter, input.copy, env, join(dir, "state"), (text) => appendLog(fd, text)).finally(() => closeLog(fd));
  removeAgyCopies(dir);
  const alarm = raiseAlarmIfChanged(input.alarm, input.ticket, input.say, "while the Reviewer ran");
  if (alarm !== undefined) return { kind: "stop", verdict: { kind: "blocked", reason: alarm, end: "alarm" } };
  if (interrupted()) return { kind: "stop", verdict: { kind: "blocked", reason: STOPPED_REASON, end: "interrupted" } };
  const login = loginProblem(worker.status, logFile);
  if (login !== undefined) return { kind: "stop", verdict: { kind: "blocked", reason: login, end: "login" } };
  if (worker.error !== undefined) return { kind: "failed", why: `the Adapter could not start: ${worker.error}` };
  input.say(`Reviewer ${worker.status !== null ? `exited ${worker.status}` : `ended by ${worker.signal}`}`);
  if (worker.status !== 0) return { kind: "failed", why: `it ended with ${worker.status ?? worker.signal}` };
  return { kind: "text", text: readFileSync(logFile, "utf8") };
}

/** Save one read round and the records so far (review.json). */
function save(state: ReviewState, round: Round, door: Door, passed: boolean): void {
  state.records.rounds.push(round);
  state.records.door = door;
  state.records.passed = passed;
  writeRunFile(state.records.ticket, "review.json", JSON.stringify(state.records, null, 2) + "\n");
}

/** The Builder's PR summary from its log, or "" when there is none or the log was not kept. */
function prSummaryOf(log: string | undefined): string {
  return log !== undefined && existsSync(log) ? parsePrSummary(readFileSync(log, "utf8")) : "";
}

/**
 * Review one Gate-passed Attempt: the next round (1; 2 is the last), the Reviewer's run and its verdict. The PR summary is the
 * Builder's of this Attempt, else the last one written.
 */
export async function reviewAttempt(state: ReviewState, input: ReviewInput): Promise<Verdict> {
  state.round += 1;
  state.log.model = state.records.model;
  const dir = reviewDir(input.ticket, state.round);
  makeRunDir(join(dir, "state"));
  state.records.prSummary = prSummaryOf(input.builderLog) || state.records.prSummary;
  const couldNot = (why: string): Verdict => ({ kind: "blocked", reason: `${COULD_NOT_RUN}: ${why}`, end: "reviewer could not run" });
  const missing = writeInputs(input, state.round, state.records.prSummary);
  if (missing !== undefined) return couldNot(missing);
  input.say(`Reviewer round ${state.round} on ${state.records.model}`);
  const ran = await runReviewer(input, state, dir);
  if (ran.kind === "stop") return ran.verdict;
  if (ran.kind === "failed") return couldNot(ran.why);
  const review = parseReview(ran.text);
  if (typeof review === "string") return couldNot(review);
  state.log.mustFix.push(review.mustFix.length);
  save(state, { round: state.round, attempt: input.attempt, ...review, turns: readTurns(join(dir, "state")).used }, stricterDoor(TICKET_DOOR, review.mergeDanger.door), review.mustFix.length === 0);
  if (review.mustFix.length === 0) return { kind: "passed" };
  if (state.round >= 2) return { kind: "blocked", reason: `the Reviewer still asks for changes after its second review: ${review.mustFix.join("; ")}`, end: "must-fix" };
  return { kind: "must-fix", findings: review.mustFix };
}
