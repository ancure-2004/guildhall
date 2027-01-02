/**
 * GitHub CLI (`gh`) calls for landed-PR checks, PR comments, and Cloud Gate artifact downloads (guild/gh-door, ADR 0009).
 */
import type { SpawnSyncReturns } from "node:child_process";
import { tmpdir } from "node:os";
import { runSync } from "../runner/steps.ts";

/** Run `gh pr view <url> --json state,mergedAt` non-interactively. */
export function ghPrView(url: string, timeoutMs: number): SpawnSyncReturns<string> {
  return runSync("gh", ["pr", "view", url, "--json", "state,mergedAt"], {
    cwd: tmpdir(),
    encoding: "utf8",
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    env: { ...process.env, GH_PROMPT_DISABLED: "1" },
  });
}

/** Run `gh api ...args` non-interactively with optional stdin input. */
export function ghApi(args: string[], timeoutMs: number, input?: string): SpawnSyncReturns<string> {
  return runSync("gh", ["api", ...args], {
    cwd: tmpdir(),
    encoding: "utf8",
    input,
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    env: { ...process.env, GH_PROMPT_DISABLED: "1" },
  });
}

/** Run `gh pr view <url> --json statusCheckRollup,headRefOid,headRefName` non-interactively. */
export function ghPrChecks(url: string, timeoutMs: number): SpawnSyncReturns<string> {
  return runSync("gh", ["pr", "view", url, "--json", "statusCheckRollup,headRefOid,headRefName"], {
    cwd: tmpdir(),
    encoding: "utf8",
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    env: { ...process.env, GH_PROMPT_DISABLED: "1" },
  });
}

/** Run `gh pr merge <url> --squash --delete-branch` non-interactively. */
export function ghPrMerge(url: string, timeoutMs: number): SpawnSyncReturns<string> {
  return runSync("gh", ["pr", "merge", url, "--squash", "--delete-branch"], {
    cwd: tmpdir(),
    encoding: "utf8",
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    env: { ...process.env, GH_PROMPT_DISABLED: "1" },
  });
}

const MAX_LOG_LINES = 200;
const MAX_LOG_BYTES = 12 * 1024;

/** Fetch trimmed failing workflow logs for a GitHub Actions run ID, bounded to ~200 lines / ~12 KB. */
export function ghFailedRunLog(runId: string, timeoutMs: number): string | undefined {
  const res = runSync("gh", ["run", "view", runId, "--log-failed"], {
    cwd: tmpdir(),
    encoding: "utf8",
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    env: { ...process.env, GH_PROMPT_DISABLED: "1" },
  });
  if (res.status !== 0 || !res.stdout) return undefined;
  const lines = res.stdout.trimEnd().split("\n");
  let trimmed = lines.slice(-MAX_LOG_LINES).join("\n");
  if (Buffer.byteLength(trimmed, "utf8") > MAX_LOG_BYTES) {
    trimmed = trimmed.slice(-MAX_LOG_BYTES);
  }
  return trimmed;
}

/** Post a comment body onto a GitHub PR via `gh pr comment --body-file -` non-interactively. */
export function ghPrComment(url: string, body: string, timeoutMs: number): SpawnSyncReturns<string> {
  return runSync("gh", ["pr", "comment", url, "--body-file", "-"], {
    cwd: tmpdir(),
    encoding: "utf8",
    input: body,
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    env: { ...process.env, GH_PROMPT_DISABLED: "1" },
  });
}

/** Download the `guild-gate-report` artifact for a GitHub Actions run ID into `destDir`. */
export function ghDownloadGateReport(runId: string, destDir: string, timeoutMs: number, repo?: string): SpawnSyncReturns<string> {
  const args = ["run", "download", runId, "--name", "guild-gate-report", "--dir", destDir];
  if (repo) args.push("--repo", repo);
  return runSync("gh", args, {
    cwd: tmpdir(),
    encoding: "utf8",
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    env: { ...process.env, GH_PROMPT_DISABLED: "1" },
  });
}

/** Fetch job/step metadata for a GitHub Actions run ID via `gh run view <runId> --json jobs`. */
export function ghRunJobs(runId: string, timeoutMs: number): SpawnSyncReturns<string> {
  return runSync("gh", ["run", "view", runId, "--json", "jobs"], {
    cwd: tmpdir(),
    encoding: "utf8",
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    env: { ...process.env, GH_PROMPT_DISABLED: "1" },
  });
}

