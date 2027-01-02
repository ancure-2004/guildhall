/**
 * Zero-token GitHub CI watcher for open Ready PRs during `guild run --watch` (watch-and-ci-fix.5)
 * and Cloud Gate `gate-report.json` polling, PR comment posting, and `--resume` retry routing (Step 4.2, Spec 0011).
 */
import { existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AdapterName } from "../config/config.ts";
import { ghDownloadGateReport, ghFailedRunLog, ghPrChecks, ghPrComment, ghRunJobs } from "../delivery/gh.ts";
import { readCloudGateReport, type CloudGateFailure, type CloudGateReport } from "../gate/gate.ts";
import { HOME_ROOT } from "../config/home-root.ts";
import type { Door } from "../review/review-output.ts";
import { asObject } from "../config/json.ts";
import { notify } from "../config/notify.ts";
import { readOutcomes } from "../board/outcomes-read.ts";
import { listItems } from "../tickets/backlog.ts";
import { projectsDir } from "../tickets/copies.ts";
import { readTicket } from "../tickets/ticket.ts";
import { gitSync, trustedGitDir } from "../sandbox/git-safe.ts";
import { startAlarm } from "./alarm.ts";
import { newReview, reviewAfterCloudGate } from "./review.ts";
import { readCiWatch, writeCiWatch, type CiWatchEntry } from "./state.ts";

export type CiFailure = {
  ticket: string;
  pr: string;
  headRefOid: string;
  headRefName: string;
  failedLogs: string;
};

type CheckRun = {
  name?: string;
  status?: string;
  conclusion?: string | null;
  detailsUrl?: string;
};

const GREEN_CONCLUSIONS = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);
const INFRA_CONCLUSIONS = new Set(["TIMED_OUT", "CANCELLED", "STARTUP_FAILURE", "ACTION_REQUIRED", "STALE"]);
const INFRA_STEP_RE = /^(Set up job|Checkout|Setup |Install |Cache |Post )/i;
const GH_TIMEOUT_MS = 15_000;

type RunJob = {
  conclusion?: string | null;
  steps?: Array<{ name?: string; conclusion?: string | null }>;
};

/** Detect whether failed GitHub CI checks are setup/infra/timeout failures rather than code/test failures. */
export function isInfraFailure(failedChecks: CheckRun[]): boolean {
  if (failedChecks.some((c) => c.conclusion && INFRA_CONCLUSIONS.has(c.conclusion.toUpperCase()))) return true;
  const seenRuns = new Set<string>();
  for (const c of failedChecks) {
    const runId = runIdFromUrl(c.detailsUrl);
    if (!runId || seenRuns.has(runId)) continue;
    seenRuns.add(runId);
    const res = ghRunJobs(runId, GH_TIMEOUT_MS);
    if (res.status !== 0 || !res.stdout) continue;
    let parsed: Record<string, unknown> | undefined;
    try { parsed = asObject(JSON.parse(res.stdout) as unknown); } catch { continue; }
    for (const job of (Array.isArray(parsed?.jobs) ? (parsed.jobs as RunJob[]) : [])) {
      const concl = typeof job.conclusion === "string" ? job.conclusion.toUpperCase() : "";
      if (!concl || GREEN_CONCLUSIONS.has(concl)) continue;
      if (INFRA_CONCLUSIONS.has(concl)) return true;
      const steps = Array.isArray(job.steps) ? job.steps : [];
      if (steps.length === 0) return true;
      const bad = steps.filter((s) => s.conclusion && !GREEN_CONCLUSIONS.has(s.conclusion.toUpperCase()));
      if (bad.length > 0 && bad.every((s) => typeof s.name === "string" && INFRA_STEP_RE.test(s.name))) return true;
    }
  }
  return false;
}

/** Open Ready PRs from outcomes.jsonl (latest outcome per ticket is `ready` with a `pr` URL). */
function openReadyPrs(): Array<{ ticket: string; pr: string }> {
  const latest = new Map<string, { state: string; pr?: string }>();
  for (const o of readOutcomes()) {
    if (typeof o.ticket !== "string" || typeof o.state !== "string") continue;
    latest.set(o.ticket, { state: o.state, pr: typeof o.pr === "string" ? o.pr : undefined });
  }
  const out: Array<{ ticket: string; pr: string }> = [];
  for (const [ticket, info] of latest) {
    if (info.state === "ready" && info.pr) out.push({ ticket, pr: info.pr });
  }
  return out;
}

/** Extract GitHub Actions run ID from a check's detailsUrl, if present. */
function runIdFromUrl(url: string | undefined): string | undefined {
  const m = url?.match(/\/actions\/runs\/(\d+)/);
  return m?.[1];
}

/**
 * Poll CI status for all open Ready PRs, sending at most one notification per commit SHA
 * for green or 0-check PRs, and returning actionable failures for the CI-fix runner.
 * Tickets listed in `inFlight` are skipped so active CI-fix runs are not re-polled mid-flight.
 */
export function pollCiWatch(maxCiFixes: number, inFlight?: ReadonlySet<string>): CiFailure[] {
  const prs = openReadyPrs();
  if (prs.length === 0) return [];

  const state = readCiWatch();
  let dirty = false;
  const failures: CiFailure[] = [];

  for (const { ticket, pr } of prs) {
    if (inFlight?.has(ticket)) continue;
    const res = ghPrChecks(pr, GH_TIMEOUT_MS);
    if (res.status !== 0 || !res.stdout) continue;

    let parsed: Record<string, unknown> | undefined;
    try {
      parsed = asObject(JSON.parse(res.stdout) as unknown);
    } catch {
      continue;
    }
    const headRefOid = typeof parsed?.headRefOid === "string" ? parsed.headRefOid : undefined;
    const headRefName = typeof parsed?.headRefName === "string" ? parsed.headRefName : "";
    const rawChecks = Array.isArray(parsed?.statusCheckRollup) ? (parsed.statusCheckRollup as CheckRun[]) : undefined;
    if (!headRefOid || !rawChecks) continue;

    const entry: CiWatchEntry = state[pr] ?? { fixCount: 0 };
    if (!state[pr]) state[pr] = entry;

    if (rawChecks.length === 0) {
      if (entry.notifiedGreenSha !== headRefOid) {
        notify(`Guildhall: ${ticket} PR ready`, `PR is ready to review - no CI checks configured (${pr})`);
        entry.notifiedGreenSha = headRefOid;
        dirty = true;
      }
      continue;
    }

    const pending = rawChecks.some((c) => c.status !== "COMPLETED");
    if (pending) continue;

    const failed = rawChecks.filter((c) => !c.conclusion || !GREEN_CONCLUSIONS.has(c.conclusion));
    if (failed.length === 0) {
      if (entry.notifiedGreenSha !== headRefOid) {
        notify(`Guildhall: ${ticket} CI green`, `PR is CI-green, ready to review and merge (${pr})`);
        entry.notifiedGreenSha = headRefOid;
        dirty = true;
      }
      continue;
    }

    if (isInfraFailure(failed)) {
      if (entry.lastHandledInfraSha === headRefOid) continue;
      notify(`Guildhall: ${ticket} CI infra error`, `CI setup/infra failure on ${pr} (0 retries burned)`);
      entry.lastHandledInfraSha = headRefOid;
      dirty = true;
      continue;
    }

    if (entry.lastHandledFailSha === headRefOid) continue;

    if (entry.fixCount >= maxCiFixes) {
      notify(`Guildhall: ${ticket} CI failed`, `CI failed on ${pr} (max CI fixes ${maxCiFixes} reached)`);
      entry.lastHandledFailSha = headRefOid;
      dirty = true;
      continue;
    }

    const logs: string[] = [];
    const seenRuns = new Set<string>();
    for (const c of failed) {
      const runId = runIdFromUrl(c.detailsUrl);
      if (runId && !seenRuns.has(runId)) {
        seenRuns.add(runId);
        const log = ghFailedRunLog(runId, GH_TIMEOUT_MS);
        if (log) logs.push(log);
      }
    }
    failures.push({ ticket, pr, headRefOid, headRefName, failedLogs: logs.join("\n---\n") });
  }

  if (dirty) writeCiWatch(state);
  return failures;
}

/** Maximum automatic Worker retries routed from Cloud Gate failures or Reviewer must-fix comments. */
export const MAX_CLOUD_GATE_RETRIES = 2;

export type CloudGatePrInput = {
  ticket: string;
  pr: string;
  ticketFile: string;
  projectDir: string;
  copy: string;
  base: string;
  adapter: string;
  adapterName: AdapterName;
  model?: string;
  fastModel?: string;
  door?: Door;
  conversationId?: string;
  maxRetries?: number;
  repo?: string;
};

export type CloudGateAction =
  | { kind: "pending"; ticket: string; pr: string }
  | { kind: "skipped"; ticket: string; pr: string; reason: string }
  | { kind: "infra-error"; ticket: string; pr: string; headRefOid: string; report: CloudGateReport; retriesUsed: number }
  | {
      kind: "resume-worker";
      ticket: string;
      pr: string;
      headRefOid: string;
      reason: "gate-failed" | "must-fix";
      retriesUsed: number;
      maxRetries: number;
      conversationId?: string;
      prompt: string;
      commentPosted?: boolean;
    }
  | { kind: "approved"; ticket: string; pr: string; headRefOid: string; evidencePack: string; commentPosted: boolean }
  | { kind: "blocked"; ticket: string; pr: string; headRefOid: string; reason: string; retriesUsed: number };

function pickCloudGateRunId(checks: CheckRun[]): string | undefined {
  const preferred = checks.find((c) => c.name && /cloud-gate|guild gate/i.test(c.name));
  const preferredId = runIdFromUrl(preferred?.detailsUrl);
  if (preferredId) return preferredId;
  for (const c of checks) {
    const id = runIdFromUrl(c.detailsUrl);
    if (id) return id;
  }
  return undefined;
}

function formatFailurePrompt(failures: CloudGateFailure[]): string {
  const lines = failures.map((f) => {
    const loc = f.file ? ` (${f.file}${f.line !== undefined ? `:${f.line}` : ""})` : "";
    return `- [${f.check}]${loc}: ${f.reason}`;
  });
  return ["Cloud Gate mechanical checks failed. Fix these issues and push:", "", ...lines].join("\n");
}

function formatMustFixPrompt(findings: string[]): string {
  return ["The local Independent Reviewer requested changes. Fix each item and push:", "", ...findings.map((f) => `- ${f}`)].join("\n");
}

/**
 * Poll one open dispatched PR for `gate-report.json`, route exit 1 (code fail) and Reviewer must-fix
 * to `--resume` (max 2 auto-fix retries), never burn retries on exit 2 infra errors, and post the
 * unified Evidence Pack or must-fix comment via `gh` on exit 0.
 */
export async function handleCloudGatePr(input: CloudGatePrInput): Promise<CloudGateAction> {
  const maxRetries = input.maxRetries ?? MAX_CLOUD_GATE_RETRIES;
  const res = ghPrChecks(input.pr, GH_TIMEOUT_MS);
  if (res.status !== 0 || !res.stdout) return { kind: "skipped", ticket: input.ticket, pr: input.pr, reason: "gh pr view failed" };

  let parsed: Record<string, unknown> | undefined;
  try {
    parsed = asObject(JSON.parse(res.stdout) as unknown);
  } catch {
    return { kind: "skipped", ticket: input.ticket, pr: input.pr, reason: "invalid gh pr view json" };
  }
  const headRefOid = typeof parsed?.headRefOid === "string" ? parsed.headRefOid : undefined;
  const rawChecks = Array.isArray(parsed?.statusCheckRollup) ? (parsed.statusCheckRollup as CheckRun[]) : undefined;
  if (!headRefOid || !rawChecks) return { kind: "skipped", ticket: input.ticket, pr: input.pr, reason: "missing statusCheckRollup or headRefOid" };
  if (rawChecks.some((c) => c.status !== "COMPLETED")) return { kind: "pending", ticket: input.ticket, pr: input.pr };

  const state = readCiWatch();
  const entry: CiWatchEntry = state[input.pr] ?? { fixCount: 0 };
  if (!state[input.pr]) state[input.pr] = entry;
  if (entry.notifiedGreenSha === headRefOid || entry.lastHandledFailSha === headRefOid || entry.lastHandledInfraSha === headRefOid) {
    return { kind: "skipped", ticket: input.ticket, pr: input.pr, reason: "commit already handled" };
  }

  let report: CloudGateReport | undefined;
  const runId = pickCloudGateRunId(rawChecks);
  if (runId) {
    const destDir = join(tmpdir(), `guild-gate-${input.ticket}-${runId}`);
    mkdirSync(destDir, { recursive: true });
    const dl = ghDownloadGateReport(runId, destDir, GH_TIMEOUT_MS, input.repo);
    const reportPath = join(destDir, "gate-report.json");
    if (dl.status === 0 && existsSync(reportPath)) {
      report = readCloudGateReport(reportPath);
    }
  }

  if (!report) {
    if (rawChecks.length === 0) return { kind: "skipped", ticket: input.ticket, pr: input.pr, reason: "no CI checks configured" };
    const failed = rawChecks.filter((c) => !c.conclusion || !GREEN_CONCLUSIONS.has(c.conclusion));
    if (failed.length === 0) {
      report = { schemaVersion: 1, exitCode: 0, status: "pass", verifyCmd: "github-ci", durationMs: 0, screenshots: [], failures: [] };
    } else if (isInfraFailure(failed)) {
      report = { schemaVersion: 1, exitCode: 2, status: "infra", verifyCmd: "github-ci", durationMs: 0, screenshots: [], failures: [{ check: "github-ci", reason: "CI setup/infra/timeout failure" }] };
    } else {
      const logs: string[] = [];
      const seenRuns = new Set<string>();
      for (const c of failed) {
        const id = runIdFromUrl(c.detailsUrl);
        if (id && !seenRuns.has(id)) {
          seenRuns.add(id);
          const log = ghFailedRunLog(id, GH_TIMEOUT_MS);
          if (log) logs.push(log);
        }
      }
      report = { schemaVersion: 1, exitCode: 1, status: "fail", verifyCmd: "github-ci", durationMs: 0, screenshots: [], failures: [{ check: "github-ci", reason: logs.join("\n---\n") || "GitHub CI check failed" }] };
    }
  }

  if (report.exitCode === 2) {
    entry.lastHandledInfraSha = headRefOid;
    writeCiWatch(state);
    notify(`Guildhall: ${input.ticket} Cloud Gate infra error`, `Infra error on ${input.pr} (0 retries burned)`);
    return { kind: "infra-error", ticket: input.ticket, pr: input.pr, headRefOid, report, retriesUsed: entry.fixCount };
  }

  if (report.exitCode === 1) {
    entry.lastHandledFailSha = headRefOid;
    if (entry.fixCount >= maxRetries) {
      writeCiWatch(state);
      notify(`Guildhall: ${input.ticket} Blocked`, `Cloud Gate failed on ${input.pr} (max retries ${maxRetries} reached)`);
      return { kind: "blocked", ticket: input.ticket, pr: input.pr, headRefOid, reason: `Cloud Gate failed after ${maxRetries} retries`, retriesUsed: entry.fixCount };
    }
    entry.fixCount += 1;
    writeCiWatch(state);
    return {
      kind: "resume-worker",
      ticket: input.ticket,
      pr: input.pr,
      headRefOid,
      reason: "gate-failed",
      retriesUsed: entry.fixCount,
      maxRetries,
      ...(input.conversationId ? { conversationId: input.conversationId } : {}),
      prompt: formatFailurePrompt(report.failures),
    };
  }

  const reviewState = newReview(input.ticket, input.model ?? "gemini-4-hydrogen-medium", input.fastModel ?? "gemini-4-hydrogen-low", input.door ?? "two-way");
  if (entry.reviewedSince && entry.priorMustFix && entry.priorMustFix.length > 0) {
    reviewState.round = 1;
    reviewState.records.reviewedSince = entry.reviewedSince;
    reviewState.records.rounds = [{ round: 1, attempt: 1, model: reviewState.model, mustFix: entry.priorMustFix, suggestions: [], mergeDanger: { door: reviewState.ticketDoor, blastRadius: "low", couldBreak: "none", safeBecause: "prior round" }, checkIdeas: [], turns: 0 }];
  }
  const outcome = await reviewAfterCloudGate(report, reviewState, {
    adapter: input.adapter,
    adapterName: input.adapterName,
    ticket: input.ticket,
    ticketFile: input.ticketFile,
    projectDir: input.projectDir,
    copy: input.copy,
    base: input.base,
    attempt: entry.fixCount + 1,
    builderLog: undefined,
    alarm: startAlarm(input.adapterName),
    say: (line) => console.error(line),
  });

  if (outcome.kind === "gate-infra") {
    entry.lastHandledInfraSha = headRefOid;
    writeCiWatch(state);
    notify(`Guildhall: ${input.ticket} Reviewer infra error`, `Infra error on ${input.pr} (0 retries burned)`);
    return { kind: "infra-error", ticket: input.ticket, pr: input.pr, headRefOid, report, retriesUsed: entry.fixCount };
  }

  if (outcome.kind === "approved") {
    const posted = ghPrComment(input.pr, outcome.evidencePack, GH_TIMEOUT_MS);
    entry.notifiedGreenSha = headRefOid;
    delete entry.pendingCiReview;
    delete entry.reviewedSince;
    delete entry.priorMustFix;
    writeCiWatch(state);
    notify(`Guildhall: ${input.ticket} Ready`, `Cloud Gate passed and Reviewer approved (${input.pr})`);
    return { kind: "approved", ticket: input.ticket, pr: input.pr, headRefOid, evidencePack: outcome.evidencePack, commentPosted: posted.status === 0 };
  }

  if (outcome.kind === "must-fix") {
    const posted = ghPrComment(input.pr, outcome.comment, GH_TIMEOUT_MS);
    entry.lastHandledFailSha = headRefOid;
    entry.reviewedSince = outcome.records.reviewedSince ?? headRefOid;
    entry.priorMustFix = outcome.findings;
    if (entry.fixCount >= maxRetries) {
      writeCiWatch(state);
      notify(`Guildhall: ${input.ticket} Blocked`, `Reviewer requested must-fix on ${input.pr} (max retries ${maxRetries} reached)`);
      return { kind: "blocked", ticket: input.ticket, pr: input.pr, headRefOid, reason: `Reviewer must-fix after ${maxRetries} retries`, retriesUsed: entry.fixCount };
    }
    entry.fixCount += 1;
    writeCiWatch(state);
    return {
      kind: "resume-worker",
      ticket: input.ticket,
      pr: input.pr,
      headRefOid,
      reason: "must-fix",
      retriesUsed: entry.fixCount,
      maxRetries,
      ...(input.conversationId ? { conversationId: input.conversationId } : {}),
      prompt: formatMustFixPrompt(outcome.findings),
      commentPosted: posted.status === 0,
    };
  }

  entry.lastHandledFailSha = headRefOid;
  writeCiWatch(state);
  return { kind: "blocked", ticket: input.ticket, pr: input.pr, headRefOid, reason: outcome.kind === "blocked" ? outcome.reason : `unexpected outcome: ${outcome.kind}`, retriesUsed: entry.fixCount };
}

export async function pollCiFirstReviews(opts: {
  adapter: string;
  adapterName: AdapterName;
  reviewerModel: string;
  reviewerFastModel: string;
  maxRetries: number;
  inFlight?: ReadonlySet<string>;
}): Promise<CiFailure[]> {
  const prs = openReadyPrs();
  if (prs.length === 0) return [];
  const state = readCiWatch();
  const items = listItems();
  const failures: CiFailure[] = [];

  for (const { ticket, pr } of prs) {
    if (opts.inFlight?.has(ticket)) continue;
    if (!state[pr]?.pendingCiReview) continue;
    const item = items.find((it) => it.id === ticket);
    if (!item) continue;
    const ticketFile = resolve(HOME_ROOT, item.body);
    const header = readTicket(ticketFile);
    if (typeof header === "string") continue;
    const projectDir = join(projectsDir(), header.project);
    if (!existsSync(projectDir)) continue;
    const trusted = trustedGitDir(projectDir);
    if (!trusted) continue;
    const baseRes = gitSync(projectDir, trusted, ["rev-parse", "origin/main"]);
    const headRes = baseRes.status === 0 && baseRes.stdout?.trim() ? baseRes : gitSync(projectDir, trusted, ["rev-parse", "HEAD"]);
    const base = headRes.stdout?.trim();
    if (!base) continue;
    const ticketCopy = join(projectsDir(), `${header.project}--${ticket}`);
    const copy = existsSync(ticketCopy) ? ticketCopy : projectDir;
    const action = await handleCloudGatePr({ ticket, pr, ticketFile, projectDir, copy, base, adapter: opts.adapter, adapterName: opts.adapterName, model: opts.reviewerModel || undefined, fastModel: opts.reviewerFastModel || undefined, door: header.door, maxRetries: opts.maxRetries });
    if (action.kind === "resume-worker") {
      failures.push({ ticket, pr, headRefOid: action.headRefOid, headRefName: "", failedLogs: action.prompt });
    }
  }
  return failures;
}

function flagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  const val = args[idx + 1];
  if (val === undefined || val.startsWith("--")) return undefined;
  return val;
}

async function runPollCloudGateCli(args: string[]): Promise<number> {
  const ticket = flagValue(args, "--ticket");
  const pr = flagValue(args, "--pr");
  const ticketFile = flagValue(args, "--ticket-file");
  const projectDir = flagValue(args, "--project-dir");
  const copy = flagValue(args, "--copy");
  const base = flagValue(args, "--base");
  const adapter = flagValue(args, "--adapter");
  if (!ticket || !pr || !ticketFile || !projectDir || !copy || !base || !adapter) {
    console.error("ci-watch.ts: --poll-cloud-gate requires --ticket, --pr, --ticket-file, --project-dir, --copy, --base, --adapter");
    return 1;
  }
  const adapterName = (flagValue(args, "--adapter-name") ?? "agy") as AdapterName;
  const rawMax = Number(flagValue(args, "--max-retries") ?? String(MAX_CLOUD_GATE_RETRIES));
  const action = await handleCloudGatePr({
    ticket,
    pr,
    ticketFile,
    projectDir,
    copy,
    base,
    adapter,
    adapterName,
    model: flagValue(args, "--model"),
    fastModel: flagValue(args, "--fast-model"),
    door: flagValue(args, "--door") === "one-way" ? "one-way" : "two-way",
    conversationId: flagValue(args, "--conversation-id"),
    maxRetries: Number.isFinite(rawMax) && rawMax >= 0 ? rawMax : MAX_CLOUD_GATE_RETRIES,
    repo: flagValue(args, "--repo"),
  });
  console.log(JSON.stringify(action));
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename) && process.argv.includes("--poll-cloud-gate")) {
  process.exitCode = await runPollCloudGateCli(process.argv.slice(2));
}
