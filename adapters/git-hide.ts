/**
 * Keep a file guild writes into a Worker's checkout out of `git status`, diffs
 * and commits, without changing anything the Project tracks. Shared by every
 * Adapter that writes per-Worker files.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gitSync } from "../guild/src/git-safe.ts";
import type { InstallLog } from "./install-log.ts";

/**
 * Git in `dir`, outside any box, through the one door (guild/src/git-safe.ts). `trusted` is the Project's real git folder when
 * `dir` is a Worker's worktree, which boxed code could have rewritten the `.git` of; the Home's own install passes none.
 */
function git(dir: string, args: string[], trusted?: string): string {
  const r = gitSync(dir, trusted, args);
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed in ${dir}: ${r.stderr.trim()}`);
  return r.stdout;
}

/** `dir` resolved, after checking it is the top folder of a git checkout. */
export function checkoutRoot(dir: string, trusted?: string): string {
  const abs = resolve(dir);
  const r = existsSync(abs) ? gitSync(abs, trusted, ["rev-parse", "--show-prefix"]) : undefined;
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
export function hideFromGit(dir: string, rel: string, log: InstallLog, trusted?: string): void {
  const tracked = git(dir, ["ls-files", "-v", "--", rel], trusted).trim();
  if (tracked) {
    if (tracked.startsWith("S ")) return;
    git(dir, ["update-index", "--skip-worktree", "--", rel], trusted);
    log.note("hid", `${join(dir, rel)} (git skip-worktree)`);
    return;
  }
  const exclude = trusted === undefined ? resolve(dir, git(dir, ["rev-parse", "--git-path", "info/exclude"]).trim()) : join(trusted, "info", "exclude");
  const before = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
  const line = `/${rel}`;
  if (before.split("\n").includes(line)) return;
  const sep = before === "" || before.endsWith("\n") ? "" : "\n";
  log.writeFile(exclude, `${before}${sep}${line}\n`);
}
