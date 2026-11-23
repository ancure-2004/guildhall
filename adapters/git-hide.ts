/**
 * Keep a file guild writes into a Worker's checkout out of `git status`, diffs
 * and commits, without changing anything the Project tracks. Shared by every
 * Adapter that writes per-Worker files.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { InstallLog } from "./install-log.ts";

function git(dir: string, args: string[]): string {
  const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed in ${dir}: ${(r.stderr || r.error?.message || "").trim()}`);
  return r.stdout;
}

/** `dir` resolved, after checking it is the top folder of a git checkout. */
export function checkoutRoot(dir: string): string {
  const abs = resolve(dir);
  const r = existsSync(abs) ? spawnSync("git", ["rev-parse", "--show-prefix"], { cwd: abs, encoding: "utf8" }) : undefined;
  if (!r || r.status !== 0) throw new Error(`${abs} is not a git checkout; give the Worker's worktree`);
  if (r.stdout.trim() !== "") throw new Error(`${abs} is inside a git checkout, not its top folder; give the Worker's worktree itself`);
  return abs;
}

/**
 * Hide `rel` (relative to the checkout root `dir`) from git:
 * - untracked: a `/<rel>` line in the checkout's `info/exclude`. `git rev-parse
 *   --git-path info/exclude` resolves to the common git dir, shared by every
 *   worktree of the Project; that is fine because the path is the same in each.
 * - tracked by the Project: `skip-worktree` in this worktree's own index, so
 *   guild's additions never show as a change or get staged, and the Project's
 *   other checkouts are untouched.
 */
export function hideFromGit(dir: string, rel: string, log: InstallLog): void {
  const tracked = git(dir, ["ls-files", "-v", "--", rel]).trim();
  if (tracked) {
    if (tracked.startsWith("S ")) return;
    git(dir, ["update-index", "--skip-worktree", "--", rel]);
    log.note("hid", `${join(dir, rel)} (git skip-worktree)`);
    return;
  }
  const exclude = resolve(dir, git(dir, ["rev-parse", "--git-path", "info/exclude"]).trim());
  const before = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
  const line = `/${rel}`;
  if (before.split("\n").includes(line)) return;
  const sep = before === "" || before.endsWith("\n") ? "" : "\n";
  log.writeFile(exclude, `${before}${sep}${line}\n`);
}
