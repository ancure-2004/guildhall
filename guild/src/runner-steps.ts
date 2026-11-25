/**
 * The Runner's steps that run other programs (ticket 03; async since ticket 07): git in the Project
 * (reads its base commit and branches, and adds the Ticket's worktree and branch),
 * the Project's setup command, and the helper that builds the environment the
 * Adapter and Verifier run with. Every program runs asynchronously, so a Worker or a Verifier
 * never blocks the other Tickets. They report what happened; runner.ts and runner-ticket.ts decide each
 * Ticket's state. This module writes no guild records: those go through runner-state.ts.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { errorMessage } from "./errors.ts";
import { asObject, readJson } from "./json.ts";
import { interrupted, stopGroup, trackGroup, untrackGroup } from "./process-group.ts";
import { stateDir } from "./state.ts";

/** What a program did: its exit status (or the signal that ended it), its output (stdout, then stderr), and why it could not start. */
export type Exec = { status: number | null; signal: string | null; output: string; error?: string; timedOut?: number };

/** How long one Gate step that runs Project code may run before its process group is stopped: 30 minutes. */
export const GATE_STEP_TIMEOUT_MS = 30 * 60_000;

/** The Gate step timeout: GATE_STEP_TIMEOUT_MS, or GUILD_GATE_STEP_TIMEOUT_MS (tests only) when it is a number of milliseconds. */
export function gateStepTimeoutMs(): number {
  const raw = process.env.GUILD_GATE_STEP_TIMEOUT_MS;
  const ms = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(ms) && ms >= 0 ? ms : GATE_STEP_TIMEOUT_MS;
}

/**
 * How to run a program (exec): `detached` gives it its own process group, so a stop takes its children too; a
 * `timeoutMs` implies that (the timeout stops the group). `log` receives every piece of its output as it
 * arrives (a file, for a Worker or a Verifier run); `onSpawn` gets its child once it has started.
 */
export type ExecOptions = { detached?: boolean; timeoutMs?: number; log?: (text: string) => void; onSpawn?: (child: ChildProcess) => void };

/** Characters of each output stream kept in memory (the last ones): what a Gate report quotes, 1 MB at most. */
export const KEEP_OUTPUT = 1024 * 1024;

/** The last KEEP_OUTPUT characters of a stream, with the new piece added. */
const keepTail = (kept: string, piece: string): string => {
  const all = kept + piece;
  return all.length > KEEP_OUTPUT ? all.slice(-KEEP_OUTPUT) : all;
};

/**
 * Run a program to its end, in `cwd`, with `env`. Never rejects: a program that cannot start says why in
 * `error`, and a group-run program is not started at all once guild run is interrupted. Its stdin is empty.
 * Its output goes to `opts.log` as it arrives; `output` keeps only the last KEEP_OUTPUT characters of each
 * stream (stdout, then stderr). At `timeoutMs` its group is stopped and `timedOut` says how long was allowed.
 */
export function exec(file: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, opts: ExecOptions = {}): Promise<Exec> {
  return new Promise((done) => {
    const group = opts.detached === true || opts.timeoutMs !== undefined;
    if (group && interrupted()) {
      done({ status: null, signal: null, output: "", error: "guild run was interrupted" });
      return;
    }
    let child: ChildProcess;
    try {
      child = spawn(file, args, { cwd, env, detached: group, stdio: ["ignore", "pipe", "pipe"] });
    } catch (err) {
      done({ status: null, signal: null, output: "", error: errorMessage(err) });
      return;
    }
    if (group) trackGroup(child);
    opts.onSpawn?.(child);
    let stdout = "";
    let stderr = "";
    let fired = false;
    const timer = opts.timeoutMs === undefined ? undefined : setTimeout(() => {
      fired = true;
      if (child.pid !== undefined) void stopGroup(child.pid);
    }, opts.timeoutMs);
    const finish = (result: Exec) => {
      clearTimeout(timer);
      if (group) untrackGroup(child);
      done(fired && opts.timeoutMs !== undefined ? { ...result, timedOut: opts.timeoutMs } : result);
    };
    child.stdout?.setEncoding("utf8").on("data", (d: string) => {
      stdout = keepTail(stdout, d);
      opts.log?.(d);
    });
    child.stderr?.setEncoding("utf8").on("data", (d: string) => {
      stderr = keepTail(stderr, d);
      opts.log?.(d);
    });
    child.on("error", (err) => finish({ status: null, signal: null, output: stdout + stderr, error: err.message }));
    child.on("close", (status, signal) => finish({ status, signal, output: stdout + stderr }));
  });
}

/**
 * The Runner's own environment without its GUILD_* and VERIFY_* keys (STUB_* test
 * hooks pass through). A Worker or Verifier adds only what its step gives it.
 */
export function inheritedEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GUILD|VERIFY)_/.test(key)));
}

/** A timeout's span as the Gate reports it: "30 min" for whole minutes, else milliseconds. */
const span = (ms: number): string => (ms % 60_000 === 0 ? `${ms / 60_000} min` : `${ms} ms`);

/** One line for a failed program: "exit 3", "signal SIGKILL", "timed out after 30 min", or why it could not start. */
export function howItEnded(e: Exec): string {
  if (e.timedOut !== undefined) return `timed out after ${span(e.timedOut)}`;
  if (e.error !== undefined) return e.error;
  return e.status !== null ? `exit ${e.status}` : `signal ${e.signal ?? "unknown"}`;
}

/** Git in `cwd`: stdout trimmed, or undefined when git fails. */
async function git(cwd: string, args: string[]): Promise<string | undefined> {
  const r = await exec("git", args, cwd, process.env);
  return r.status === 0 && r.error === undefined ? r.output.trim() : undefined;
}

/** The commit `main` points at in the Project, or undefined when there is no such branch. */
export function mainCommit(projectDir: string): Promise<string | undefined> {
  return git(projectDir, ["rev-parse", "--verify", "--quiet", "main^{commit}"]);
}

/** Whether the Project has a local branch with this name. */
export async function branchExists(projectDir: string, branch: string): Promise<boolean> {
  return (await git(projectDir, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`])) !== undefined;
}

/** Make a branch from `main` in a new worktree. Returns git's error when that fails. */
export async function addWorktree(projectDir: string, branch: string, worktree: string): Promise<string | undefined> {
  const r = await exec("git", ["-C", projectDir, "worktree", "add", "-b", branch, worktree, "main"], projectDir, process.env);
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
export async function runSetup(project: string, worktree: string): Promise<string | undefined> {
  const argv = projectSetup(project);
  if (typeof argv === "string") return argv;
  if (argv.length === 0) return undefined;
  const r = await exec(argv[0], argv.slice(1), worktree, inheritedEnv());
  return r.status === 0 && r.error === undefined ? undefined : howItEnded(r);
}
