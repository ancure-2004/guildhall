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
import { reachableWithoutLinks } from "./regular-file.ts";
import { safeGitCommand, trustedGitDir } from "./git-safe.ts";
import { newHome, type StepHomes } from "./runner-home.ts";
import { bwrapBinary, BWRAP_MISSING, boxedCommand, projectBinds } from "./sandbox.ts";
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
export type ExecOptions = {
  detached?: boolean;
  timeoutMs?: number;
  log?: (text: string) => void;
  onSpawn?: (child: ChildProcess) => void;
  /** Stop the group when the program's own process exits, so what it left running ends too (the pipes then close). */
  stopGroupOnExit?: boolean;
};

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
    /** The group stop started when the leader exits (stopGroupOnExit): the result waits for it, so nothing it left is still running. */
    let stopped: Promise<void> | undefined;
    const finish = (result: Exec) => {
      clearTimeout(timer);
      if (group) untrackGroup(child);
      const out = fired && opts.timeoutMs !== undefined ? { ...result, timedOut: opts.timeoutMs } : result;
      if (stopped === undefined) done(out);
      else void stopped.then(() => done(out));
    };
    child.stdout?.setEncoding("utf8").on("data", (d: string) => {
      stdout = keepTail(stdout, d);
      opts.log?.(d);
    });
    child.stderr?.setEncoding("utf8").on("data", (d: string) => {
      stderr = keepTail(stderr, d);
      opts.log?.(d);
    });
    child.on("exit", () => {
      if (opts.stopGroupOnExit === true && child.pid !== undefined) stopped = stopGroup(child.pid);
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

/** The last output lines a Blocked reason quotes, and how many characters it may take. */
export const REASON_LINES = 5;
export const REASON_CHARS = 300;

/** The last `count` non-empty lines of `text`, joined on one line; "no output" when there are none. */
export function lastLines(text: string, count: number): string {
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l !== "");
  if (lines.length === 0) return "no output";
  return lines.slice(-count).join(" / ");
}

/** The tail of a program's output that a Blocked reason quotes: its last REASON_LINES lines, at most REASON_CHARS characters. */
export function reasonTail(output: string): string {
  return lastLines(output, REASON_LINES).slice(0, REASON_CHARS);
}

/**
 * Git in `checkout`, outside the box, through the one door (git-safe.ts): `trusted` is the Project's real git folder
 * (trustedGitDir); a checkout whose .git is not the one git wrote, or no trusted folder, is refused with the reason in `error`.
 */
export async function gitIn(checkout: string, trusted: string | undefined, args: string[]): Promise<Exec> {
  if (trusted === undefined) return { status: null, signal: null, output: "", error: `${checkout}/.git is not the Project's git folder, so git is not run there` };
  const command = safeGitCommand(checkout, trusted, args);
  if ("refused" in command) return { status: null, signal: null, output: "", error: command.refused };
  return exec(command.file, command.args, checkout, command.env);
}

/** Git in the Project's main clone: stdout trimmed, or undefined when git fails. */
async function git(projectDir: string, args: string[]): Promise<string | undefined> {
  const r = await gitIn(projectDir, trustedGitDir(projectDir), args);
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
  const r = await gitIn(projectDir, trustedGitDir(projectDir), ["worktree", "add", "-b", branch, worktree, "main"]);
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

/**
 * The Project's own ./setup at its root, in `worktree`: "absent" when there is none, "refused" when the
 * path exists but is a symlink or other non-regular file (never followed, regular-file.ts), else "present".
 */
function ownSetup(worktree: string): "absent" | "refused" | "present" {
  if (!reachableWithoutLinks(worktree, "setup", false)) return "refused";
  return existsSync(join(worktree, "setup")) ? "present" : "absent";
}

/**
 * A Project setup command (its own ./setup, or the private fallback), run inside the box (ADR 0008) with the same binds as the
 * Gate's Project-code steps (projectBinds), in its own group with the Gate step timeout; that group is stopped when setup exits,
 * so nothing it left running survives. Returns why it failed (`label`, its exit or signal, or the timeout, then its last output
 * lines), or undefined when it passed.
 */
async function runBoxedSetup(argv: string[], label: string, worktree: string, trusted: string, homes: StepHomes): Promise<string | undefined> {
  if (bwrapBinary() === undefined) return BWRAP_MISSING;
  const project = projectBinds(worktree, trusted);
  if ("refused" in project) return project.refused;
  const boxed = boxedCommand(argv, project.binds, worktree, inheritedEnv(), { home: newHome(homes), cache: homes.cache });
  const e = await exec(boxed.file, boxed.args, worktree, boxed.env, { detached: true, timeoutMs: gateStepTimeoutMs(), stopGroupOnExit: true });
  if (e.status === 0 && e.error === undefined) return undefined;
  return `${label}${howItEnded(e)}: ${reasonTail(e.output)}`;
}

/**
 * Run the Project's setup in the worktree: its own ./setup when it has one, else the private setup command from
 * state/projects, either one boxed the same way, else nothing. Returns why it failed, or undefined when it passed (or there is none).
 */
export async function runSetup(project: string, worktree: string, trusted: string, homes: StepHomes): Promise<string | undefined> {
  const own = ownSetup(worktree);
  if (own === "refused") return "./setup is not a regular file, so it does not run";
  if (own === "present") return runBoxedSetup([join(worktree, "setup")], "./setup ", worktree, trusted, homes);
  const argv = projectSetup(project);
  if (typeof argv === "string") return argv;
  if (argv.length === 0) return undefined;
  return runBoxedSetup(argv, "", worktree, trusted, homes);
}
