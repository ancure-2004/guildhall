/**
 * GitHub CLI (`gh`) calls for landed-PR checks (guild/gh-door, ADR 0009).
 */
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { tmpdir } from "node:os";

/** Run `gh pr view <url> --json state,mergedAt` non-interactively. */
export function ghPrView(url: string, timeoutMs: number): SpawnSyncReturns<string> {
  return spawnSync("gh", ["pr", "view", url, "--json", "state,mergedAt"], {
    cwd: tmpdir(),
    encoding: "utf8",
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    env: { ...process.env, GH_PROMPT_DISABLED: "1" },
  });
}

/** Run `gh api ...args` non-interactively with optional stdin input. */
export function ghApi(args: string[], timeoutMs: number, input?: string): SpawnSyncReturns<string> {
  return spawnSync("gh", ["api", ...args], {
    cwd: tmpdir(),
    encoding: "utf8",
    input,
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    env: { ...process.env, GH_PROMPT_DISABLED: "1" },
  });
}
