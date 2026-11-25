/**
 * The Runner's steps that run other programs (ticket 03): git in the Project
 * (reads its base commit and branches, and adds the Ticket's worktree and branch),
 * the Project's setup command, and the helper that builds the environment the
 * Adapter and Verifier run with. They report what happened; runner.ts decides each
 * Ticket's state. This module writes no guild records: those go through runner-state.ts.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { asObject, readJson } from "./json.ts";
import { stateDir } from "./state.ts";

/** What a program did: its exit status (or the signal that ended it), its output (stdout, then stderr), and why it could not start. */
export type Exec = { status: number | null; signal: string | null; output: string; error?: string };

/** Output is kept in memory for the Runner's log; large enough for a long agy run. */
const MAX_OUTPUT = 256 * 1024 * 1024;

/** Run a program to its end, in `cwd`, with `env`. Never throws. */
export function exec(file: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): Exec {
  const r = spawnSync(file, args, { cwd, env, encoding: "utf8", maxBuffer: MAX_OUTPUT });
  return { status: r.status, signal: r.signal, output: (r.stdout ?? "") + (r.stderr ?? ""), error: r.error?.message };
}

/**
 * The Runner's own environment without its GUILD_* and VERIFY_* keys (STUB_* test
 * hooks pass through). A Worker or Verifier adds only what its step gives it.
 */
export function inheritedEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GUILD|VERIFY)_/.test(key)));
}

/** One line for a failed program: "exit 3", "signal SIGKILL", or why it could not start. */
export function howItEnded(e: Exec): string {
  if (e.error !== undefined) return e.error;
  return e.status !== null ? `exit ${e.status}` : `signal ${e.signal ?? "unknown"}`;
}

/** Git in `cwd`: stdout trimmed, or undefined when git fails. */
function git(cwd: string, args: string[]): string | undefined {
  const r = exec("git", args, cwd, process.env);
  return r.status === 0 && r.error === undefined ? r.output.trim() : undefined;
}

/** The commit `main` points at in the Project, or undefined when there is no such branch. */
export function mainCommit(projectDir: string): string | undefined {
  return git(projectDir, ["rev-parse", "--verify", "--quiet", "main^{commit}"]);
}

/** Whether the Project has a local branch with this name. */
export function branchExists(projectDir: string, branch: string): boolean {
  return git(projectDir, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]) !== undefined;
}

/** Make a branch from `main` in a new worktree. Returns git's error when that fails. */
export function addWorktree(projectDir: string, branch: string, worktree: string): string | undefined {
  const r = exec("git", ["-C", projectDir, "worktree", "add", "-b", branch, worktree, "main"], projectDir, process.env);
  return r.status === 0 && r.error === undefined ? undefined : `git worktree add failed: ${(r.output || r.error || howItEnded(r)).trim()}`;
}

/**
 * The Project's setup command from state/projects/<project>.json, `{"setup": ["argv", ...]}`:
 * [] when there is none (the default), or the reason the file is refused.
 */
export function projectSetup(project: string): string[] | string {
  const file = join(stateDir(), "projects", `${project}.json`);
  if (!existsSync(file)) return [];
  let setup: unknown;
  try {
    setup = asObject(readJson(file))?.setup;
  } catch {
    return `cannot read ${file}`;
  }
  if (setup === undefined) return [];
  if (!Array.isArray(setup) || !setup.every((s): s is string => typeof s === "string")) {
    return `setup in ${file} must be a list of strings`;
  }
  return setup;
}

/** Run one Project's setup command in the worktree. Returns why it failed, or undefined when it passed (or there is none). */
export function runSetup(project: string, worktree: string): string | undefined {
  const argv = projectSetup(project);
  if (typeof argv === "string") return argv;
  if (argv.length === 0) return undefined;
  const r = exec(argv[0], argv.slice(1), worktree, inheritedEnv());
  return r.status === 0 && r.error === undefined ? undefined : howItEnded(r);
}
