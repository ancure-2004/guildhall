/**
 * The Reviewer step (day-4 ticket 09; roles/reviewer/reviewer.md): after the Gate passes an Attempt, one Reviewer Worker runs in the Ticket's copy,
 * read-only inside the Box (adapters/agy/worker.ts binds the copy read-only; the Rail denies the Role every write), on config.reviewer.model
 * for Round 1 of a one-way door and config.reviewer.fastModel otherwise.
 * Also supports Cloud Gate-first local review (`reviewAfterCloudGate` and `--cloud-review`, Step 3.2, Spec 0011): skips the Reviewer
 * entirely when `gate-report.json` is exit 1 (code fail) or exit 2 (infra), and builds the unified Evidence Pack on APPROVE or the
 * sanitized `must-fix` comment on reject.
 * It does not take the Verifier queue. Round 1 reviews the diff from the base and posts numbered proof-only findings (`F1`, `F2`, ...),
 * recording `reviewedSince` (HEAD SHA). Round 2 runs on the incremental diff `git diff <reviewedSince>..HEAD` and checks only those
 * prior findings (no new nitpicks). Reviewer exit 2 is treated as `infra-error` (0 retries burned).
 * Inputs live under `state/runs/<ticket>/review-<round>/` with its worker.log. Its fixed output is read by review-output.ts.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { configFile, type AdapterName } from "../config/config.ts";
import { HOME_ROOT } from "../config/home-root.ts";
import { cloudEvidencePackBody, formatMustFixComment } from "../delivery/body.ts";
import { readCloudGateReport, type CloudGateFailure, type CloudGateReport } from "../gate/gate.ts";
import { copyChanges } from "../tickets/copy-changes.ts";
import { gitSync, trustedGitDir } from "../sandbox/git-safe.ts";
import { baselineText } from "../review/review-baseline.ts";
import { reviewDiff } from "../review/review-diff.ts";
import { parsePrSummary, parseReview, REVIEW_TEMPLATE, stricterDoor, type Door, type MergeDanger } from "../review/review-output.ts";
import { stateDir } from "../config/state.ts";
import { startAlarm, type Alarm } from "./alarm.ts";
import { makeRunDir, writeRunFile } from "./state.ts";
import { inheritedEnv } from "./steps.ts";
import { loginDir, runBoxedWorker, writeHooks } from "./worker.ts";

/** The Blocked reason's start when the Reviewer could not give a readable review. */
export const COULD_NOT_RUN = "the Reviewer could not run";

/** Hard cap on Reviewer rounds (Round 1 full + Round 2 incremental verification). */
export const MAX_REVIEW_ROUNDS = 2;

/** Number proof-only must-fix findings as `F1: ...`, `F2: ...` (leaving already-numbered items untouched). */
export function numberFindings(findings: string[]): string[] {
  return findings.map((f, i) => {
    const trimmed = f.trim();
    return /^F\d+[:\s]/i.test(trimmed) ? trimmed : `F${i + 1}: ${trimmed}`;
  });
}

/** Current HEAD commit SHA in `dir`, or undefined if unreadable. */
function headSha(dir: string): string | undefined {
  const trusted = trustedGitDir(dir);
  if (!trusted) return undefined;
  const res = gitSync(dir, trusted, ["rev-parse", "HEAD"]);
  const sha = res.status === 0 ? res.stdout?.trim() : "";
  return sha || undefined;
}

/** Incremental git diff between `sinceSha` and `HEAD` in `copy`, or undefined if unreachable. */
function incrementalDiff(copy: string, sinceSha: string): string | undefined {
  const trusted = trustedGitDir(copy);
  if (!trusted) return undefined;
  const res = gitSync(copy, trusted, ["diff", `${sinceSha}..HEAD`]);
  return res.status === 0 ? res.stdout : undefined;
}

/** What the outcome line records of the review: the Reviewer's model once one was started, and the must-fix count of each round read. */
export type ReviewLog = { model: string; mustFix: number[] };

/** One round in the Ticket's records. */
type Round = { round: number; attempt: number; model: string; mustFix: string[]; suggestions: string[]; mergeDanger: MergeDanger; checkIdeas: string[]; turns: number; reviewedSince?: string };

/** The Ticket's records for the delivery step (review.json): the Reviewer's latest model, whether the last round passed, the door (never looser than the Ticket's), the Builder's PR summary, the last reviewed SHA, and every round. */
export type Records = { ticket: string; model: string; passed: boolean; door: Door; prSummary: string; reviewedSince?: string; rounds: Round[] };

/** One Ticket's review so far: the round count, both configured models, the outcome line's part, and the records. */
export type ReviewState = { round: number; model: string; fastModel: string; log: ReviewLog; ticketDoor: Door; records: Records };

/** What one Gate-passed Attempt's review decided; `end` is how the Attempt's record ends. */
export type Verdict = { kind: "passed" } | { kind: "must-fix"; findings: string[] } | { kind: "blocked"; reason: string; end: string };

/** What the review of one Gate-passed Attempt needs. */
export type ReviewInput = {
  adapter: string;
  adapterName: AdapterName;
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

/** A new review state for one Ticket, on `model` / `fastModel`; `door` is the Ticket's own (its header), which the Reviewer may tighten, never loosen. */
export function newReview(ticket: string, model: string, fastModel: string, door: Door): ReviewState {
  return { round: 0, model, fastModel, log: { model: "", mustFix: [] }, ticketDoor: door, records: { ticket, model, passed: false, door, prSummary: "", rounds: [] } };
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
    GUILD_HOME: HOME_ROOT,
    GUILD_RECORDS: dir,
    GUILD_REVIEW_DIR: dir,
    GUILD_REVIEW_ROUND: String(round),
    GUILD_ATTEMPT: String(input.attempt),
    GUILD_CONFIG: configFile(),
    GUILD_LOGIN_DIR: loginDir(),
  };
}

/** Write the Reviewer's inputs (the diff or incremental Round 2 diff, the PR summary, and on Round 2 Round 1's numbered must-fix list) into its folder; the reason it could not, or undefined. */
function writeInputs(input: ReviewInput, round: number, prSummary: string, prevMustFix?: string[], reviewedSince?: string): string | undefined {
  const changes = copyChanges(input.projectDir, input.copy, input.base);
  const incDiff = round >= 2 && reviewedSince !== undefined ? incrementalDiff(input.copy, reviewedSince) : undefined;
  const diff = incDiff !== undefined ? incDiff : (changes === undefined ? undefined : reviewDiff(changes));
  if (diff === undefined) return "the diff from the base could not be listed";
  writeRunFile(input.ticket, `review-${round}/baseline.json`, baselineText(input.copy, changes?.files ?? []));
  writeRunFile(input.ticket, `review-${round}/template.md`, REVIEW_TEMPLATE);
  writeRunFile(input.ticket, `review-${round}/diff.patch`, diff === "" ? "(no file changed)\n" : diff);
  writeRunFile(input.ticket, `review-${round}/pr-summary.md`, prSummary === "" ? "(the Builder wrote no PR summary)\n" : `${prSummary}\n`);
  if (prevMustFix !== undefined && prevMustFix.length > 0) {
    const sinceLine = reviewedSince !== undefined ? [`reviewedSince: ${reviewedSince}`, ""] : [];
    writeRunFile(input.ticket, `review-${round}/must-fix.md`, ["# Round 1 must-fix list", "", ...sinceLine, ...prevMustFix.map((f) => `- ${f}`), ""].join("\n"));
  }
  return undefined;
}

/** How one Reviewer run ended: its log's text + turns, why it failed, or a stop (alarm, interrupt, hooks) that ends the Ticket. */
type Ran = { kind: "text"; text: string; turns: number } | { kind: "failed"; why: string; exitCode?: number | null } | { kind: "stop"; verdict: Verdict };

/** Run the Reviewer Worker once in the Ticket's copy, its output streaming to worker.log. */
async function runReviewer(input: ReviewInput, state: ReviewState, dir: string): Promise<Ran> {
  const hooks = writeHooks(input.copy, input.adapterName);
  if (hooks !== undefined) return { kind: "stop", verdict: { kind: "blocked", reason: `worker hooks: ${hooks}`, end: "gate blocked" } };
  const res = await runBoxedWorker({
    adapter: input.adapter,
    adapterName: input.adapterName,
    copy: input.copy,
    dir,
    env: reviewEnv(input, state.records.model, state.round, dir),
    ticket: input.ticket,
    alarm: input.alarm,
    alarmWhen: "while the Reviewer ran",
    say: input.say,
  });
  if (res.kind === "stopped") {
    if (res.end === "adapter could not start") return { kind: "failed", why: res.reason };
    return { kind: "stop", verdict: { kind: "blocked", reason: res.reason, end: res.end } };
  }
  const { worker, budget, logFile } = res;
  input.say(`Reviewer ${worker.status !== null ? `exited ${worker.status}` : `ended by ${worker.signal}`}`);
  if (worker.status !== 0) return { kind: "failed", why: `it ended with ${worker.status ?? worker.signal}`, exitCode: worker.status };
  return { kind: "text", text: readFileSync(logFile, "utf8"), turns: budget.used };
}

/** Save one read round and the records so far (review.json). */
function save(state: ReviewState, round: Round, door: Door, passed: boolean): void {
  state.records.rounds.push(round);
  state.records.door = door;
  state.records.passed = passed;
  writeRunFile(state.records.ticket, "review.json", JSON.stringify(state.records, null, 2) + "\n");
}

/** The Builder's PR summary from its log, or "" when there is none or the log was not kept. */
export function prSummaryOf(log: string | undefined): string {
  return log !== undefined && existsSync(log) ? parsePrSummary(readFileSync(log, "utf8")) : "";
}

/**
 * Review one Gate-passed Attempt: the next round (1; 2 is the last), the Reviewer's run and its verdict. The PR summary is the
 * Builder's of this Attempt, else the last one written.
 */
export async function reviewAttempt(state: ReviewState, input: ReviewInput): Promise<Verdict> {
  state.round += 1;
  const roundModel = state.ticketDoor === "one-way" && state.round === 1 ? state.model : state.fastModel;
  state.log.model = roundModel;
  state.records.model = roundModel;
  const dir = reviewDir(input.ticket, state.round);
  makeRunDir(join(dir, "state"));
  state.records.prSummary = prSummaryOf(input.builderLog) || state.records.prSummary;
  const couldNot = (why: string, end = "reviewer could not run"): Verdict => ({ kind: "blocked", reason: `${COULD_NOT_RUN}: ${why}`, end });
  const missing = writeInputs(input, state.round, state.records.prSummary, state.records.rounds.at(-1)?.mustFix, state.records.reviewedSince);
  if (missing !== undefined) return couldNot(missing);
  input.say(`Reviewer round ${state.round} on ${roundModel}`);
  const ran = await runReviewer(input, state, dir);
  if (ran.kind === "stop") return ran.verdict;
  if (ran.kind === "failed") return couldNot(ran.why, ran.exitCode === 2 ? "infra-error" : "reviewer could not run");
  const review = parseReview(ran.text);
  if (typeof review === "string") return couldNot(review);
  const numbered = numberFindings(review.mustFix);
  const currentHead = headSha(input.copy);
  state.log.mustFix.push(numbered.length);
  if (currentHead !== undefined) state.records.reviewedSince = currentHead;
  save(state, { round: state.round, attempt: input.attempt, model: roundModel, ...review, mustFix: numbered, turns: ran.turns, ...(currentHead !== undefined ? { reviewedSince: currentHead } : {}) }, stricterDoor(state.ticketDoor, review.mergeDanger.door), numbered.length === 0);
  if (numbered.length === 0) return { kind: "passed" };
  if (state.round >= MAX_REVIEW_ROUNDS) return { kind: "blocked", reason: `the Reviewer still asks for changes after its second review: ${numbered.join("; ")}`, end: "must-fix" };
  return { kind: "must-fix", findings: numbered };
}

/** Decision of the Cloud Gate + local Independent Reviewer step (Step 3.2, Spec 0011). */
export type CloudReviewOutcome =
  | { kind: "approved"; report: CloudGateReport; verdict: Extract<Verdict, { kind: "passed" }>; records: Records; evidencePack: string }
  | { kind: "must-fix"; report: CloudGateReport; findings: string[]; comment: string; records: Records }
  | { kind: "gate-failed"; report: CloudGateReport; failures: CloudGateFailure[] }
  | { kind: "gate-infra"; report: CloudGateReport; failures: CloudGateFailure[] }
  | { kind: "blocked"; report: CloudGateReport; reason: string; end: string };

/**
 * Run the local Independent Reviewer ONLY when a Cloud Gate report passed (exit 0).
 * Exit 1 (code fail) and exit 2 (infra) return immediately without invoking the Reviewer (0 tokens spent).
 */
export async function reviewAfterCloudGate(
  report: CloudGateReport,
  state: ReviewState,
  input: ReviewInput,
  runReview?: (state: ReviewState, input: ReviewInput) => Promise<Verdict>,
): Promise<CloudReviewOutcome> {
  if (report.exitCode === 1) return { kind: "gate-failed", report, failures: report.failures };
  if (report.exitCode !== 0) return { kind: "gate-infra", report, failures: report.failures };
  const verdict = await (runReview ?? reviewAttempt)(state, input);
  if (verdict.kind === "passed") {
    const latest = state.records.rounds.at(-1);
    const evidencePack = cloudEvidencePackBody({
      ticket: input.ticket,
      report,
      reviewerModel: state.records.model,
      door: state.records.door,
      mergeDanger: latest?.mergeDanger,
      suggestions: latest?.suggestions ?? [],
      strip: [input.copy, input.projectDir],
    });
    return { kind: "approved", report, verdict, records: state.records, evidencePack };
  }
  if (verdict.kind === "must-fix") {
    const comment = formatMustFixComment(verdict.findings, {
      ticket: input.ticket,
      round: state.round,
      strip: [input.copy, input.projectDir],
    });
    return { kind: "must-fix", report, findings: verdict.findings, comment, records: state.records };
  }
  if (verdict.kind === "blocked" && verdict.end === "infra-error") {
    return { kind: "gate-infra", report, failures: [{ check: "reviewer", reason: verdict.reason }] };
  }
  return { kind: "blocked", report, reason: verdict.reason, end: verdict.end };
}

function flagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  const val = args[idx + 1];
  if (val === undefined || val.startsWith("--")) return undefined;
  return val;
}

async function runCloudReviewCli(args: string[]): Promise<number> {
  const gateReportPath = flagValue(args, "--gate-report");
  const ticket = flagValue(args, "--ticket");
  const ticketFile = flagValue(args, "--ticket-file");
  const projectDir = flagValue(args, "--project-dir");
  const copy = flagValue(args, "--copy");
  const base = flagValue(args, "--base");
  const adapter = flagValue(args, "--adapter");
  const adapterNameRaw = flagValue(args, "--adapter-name") ?? "agy";
  if (!gateReportPath || !ticket || !ticketFile || !projectDir || !copy || !base || !adapter) {
    console.error("review.ts: --cloud-review requires --gate-report, --ticket, --ticket-file, --project-dir, --copy, --base, --adapter");
    return 1;
  }
  const adapterName = adapterNameRaw as AdapterName;
  const model = flagValue(args, "--model") ?? "gemini-4-hydrogen-medium";
  const fastModel = flagValue(args, "--fast-model") ?? "gemini-4-hydrogen-low";
  const door: Door = flagValue(args, "--door") === "one-way" ? "one-way" : "two-way";
  const rawAttempt = Number(flagValue(args, "--attempt") ?? "1");
  const attempt = Number.isFinite(rawAttempt) && rawAttempt >= 1 ? rawAttempt : 1;
  const builderLog = flagValue(args, "--builder-log");
  const report = readCloudGateReport(gateReportPath);
  const state = newReview(ticket, model, fastModel, door);
  const alarm = startAlarm(adapterName);
  const outcome = await reviewAfterCloudGate(report, state, {
    adapter,
    adapterName,
    ticket,
    ticketFile,
    projectDir,
    copy,
    base,
    attempt,
    builderLog,
    alarm,
    say: (line) => console.error(line),
  });
  console.log(JSON.stringify(outcome));
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename) && process.argv.includes("--cloud-review")) {
  process.exitCode = await runCloudReviewCli(process.argv.slice(2));
}
