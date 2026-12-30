/**
 * Zero-token GitHub CI watcher for open Ready PRs during `guild run --watch` (watch-and-ci-fix.5).
 */
import { ghFailedRunLog, ghPrChecks } from "../delivery/gh.ts";
import { asObject } from "../config/json.ts";
import { notify } from "../config/notify.ts";
import { readOutcomes } from "../board/outcomes-read.ts";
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
const GH_TIMEOUT_MS = 15_000;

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
