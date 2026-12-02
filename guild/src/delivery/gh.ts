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
