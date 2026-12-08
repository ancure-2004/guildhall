/**
 * Keep a file guild writes into a Worker's checkout out of `git status`, diffs
 * and commits, without changing anything the Project tracks. Shared by every
 * Adapter that writes per-Worker files.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { gitSync } from "../guild/src/sandbox/git-safe.ts";
import type { InstallLog } from "./install-log.ts";

/**
 * Git in `dir`, outside any box, through the one door (guild/src/sandbox/git-safe.ts). `trusted` is the Project's real git folder when
 * `dir` is a Worker's folder made by hand, whose `.git` boxed code could have rewritten; the Home's own install passes none.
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
  if (!r || r.status !== 0) throw new Error(`${abs} is not a git checkout; give the Worker's folder`);
  if (r.stdout.trim() !== "") throw new Error(`${abs} is inside a git checkout, not its top folder; give the Worker's folder itself`);
  return abs;
}

/**
 * Hide `rel` (relative to the checkout root `dir`) from git:
 * - untracked (or a directory that may contain untracked files): a `/<rel>` line
 *   in the checkout's `info/exclude` (the checkout's own git folder when `trusted`
 *   names it, as for a Ticket's copy; else where `git rev-parse --git-path info/exclude`
 *   resolves).
 * - tracked by the Project: `skip-worktree` in this checkout's own index for each
 *   tracked file under `rel`, so guild's additions never show as a change or get
 *   staged, and the Project's other checkouts are untouched.
 */
export function hideFromGit(dir: string, rel: string, log: InstallLog, trusted?: string): void {
  const tracked = git(dir, ["ls-files", "-v", "--", rel], trusted).trim();
  if (tracked) {
    for (const entry of tracked.split(/\r?\n/)) {
      if (!entry || entry.startsWith("S ")) continue;
      const filePath = entry.slice(2);
      git(dir, ["update-index", "--skip-worktree", "--", filePath], trusted);
      log.note("hid", `${join(dir, filePath)} (git skip-worktree)`);
    }
    const target = join(dir, rel);
    if (!existsSync(target) || !statSync(target).isDirectory()) return;
  }
  const exclude = trusted === undefined ? resolve(dir, git(dir, ["rev-parse", "--git-path", "info/exclude"]).trim()) : join(trusted, "info", "exclude");
  const before = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
  const line = `/${rel}`;
  if (before.split(/\r?\n/).map((l) => l.trim()).includes(line)) return;
  const sep = before === "" || before.endsWith("\n") ? "" : "\n";
  log.writeFile(exclude, `${before}${sep}${line}\n`);
}
