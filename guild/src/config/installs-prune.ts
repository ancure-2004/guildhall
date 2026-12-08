/**
 * `guild project installs <name> --prune` (IB.5).
 * Keeps current hash + newest other completed store (by .complete mtime).
 * Removes older stores and their build-<hash>/ folders.
 * Never removes .building folders, or a store whose .lock is held by a live process.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { isInstallBuilt, projectInstallConfig } from "./installs.ts";
import { isLiveGuild } from "../board/live-guild.ts";
import { removeRunnerPath } from "../runner/state.ts";
import { stateDir } from "./state.ts";

/** What `pruneProjectInstalls` returns: output lines to print, or refusal. */
export type PruneResult = { lines: string[] } | { refused: string };

/** Check whether a store hash has an active lock held by a live process. */
function isLockHeld(installsDir: string, hash: string): boolean {
  const lockFile = join(installsDir, `${hash}.lock`);
  if (!existsSync(lockFile)) return false;
  try {
    const pid = parseInt(readFileSync(lockFile, "utf8").trim(), 10);
    return !isNaN(pid) && isLiveGuild(pid);
  } catch {
    return false;
  }
}

/**
 * Prune install stores for Project `name`, keeping current + newest other completed store.
 */
export function pruneProjectInstalls(name: string): PruneResult {
  const config = projectInstallConfig(name);
  if (config === undefined) return { refused: "no installs set" };
  if ("refused" in config) return { refused: config.refused };

  const currentHash = config.hash;
  const installsDir = join(stateDir(), "installs", name);
  if (!existsSync(installsDir)) return { lines: ["nothing to prune"] };

  const entries = readdirSync(installsDir);
  const completedCandidates: Array<{ hash: string; mtimeMs: number }> = [];

  for (const entry of entries) {
    if (entry.startsWith(".") || entry.endsWith(".building") || entry.endsWith(".lock") || entry.startsWith("build-")) {
      continue;
    }
    const storePath = join(installsDir, entry);
    if (!isInstallBuilt(name, entry)) continue;
    if (entry === currentHash) continue;
    if (isLockHeld(installsDir, entry)) continue;

    try {
      const s = statSync(join(storePath, ".complete"));
      completedCandidates.push({ hash: entry, mtimeMs: s.mtimeMs });
    } catch {
      continue;
    }
  }

  completedCandidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const candidatesToRemove = completedCandidates.slice(1);

  if (candidatesToRemove.length === 0) {
    return { lines: ["nothing to prune"] };
  }

  const lines: string[] = [];
  for (const item of candidatesToRemove) {
    const storePath = join(installsDir, item.hash);
    const buildPath = join(installsDir, `build-${item.hash}`);
    removeRunnerPath(storePath);
    if (existsSync(buildPath)) {
      removeRunnerPath(buildPath);
    }
    lines.push(item.hash);
  }

  return { lines };
}
