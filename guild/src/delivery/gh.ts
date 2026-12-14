/**
 * GitHub CLI (`gh`) calls for landed-PR checks (guild/gh-door, ADR 0009).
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

