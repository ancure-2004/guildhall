/**
 * The Runner's steps that run other programs (ticket 03; async since ticket 07): git in the Project
 * (fetches origin, reads the base commit and branches, and makes the Ticket's copy with its branch);
 * the Project's setup is in gate/setup.ts (C4.2). Also the helper that builds the environment the
 * Adapter and Verifier run with. Every program runs asynchronously, so a Worker or a Verifier
 * never blocks the other Tickets. They report what happened; runner/index.ts and runner/ticket.ts decide each
 * Ticket's state. This module writes no guild records: those go through runner/state.ts.
 */
import {
  spawn,
  spawnSync,
  type ChildProcess,
  type SpawnSyncOptions,
  type SpawnSyncOptionsWithBufferEncoding,
  type SpawnSyncOptionsWithStringEncoding,
  type SpawnSyncReturns,
} from "node:child_process";
import { accessSync, constants, existsSync, lstatSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { errorMessage } from "../config/errors.ts";
import { HOME_ROOT, PACKAGE_ROOT } from "../config/home-root.ts";
import { gitUntrustedCopy, trustedGitDir } from "../sandbox/git-safe.ts";
import { interrupted, stopGroup, trackGroup, untrackGroup } from "../sandbox/process-group.ts";
import { boxBinary, boxMissingMessage, boxedCommand, projectBinds } from "../sandbox/sandbox.ts";
import { newHome, stepCaches, type StepHomes } from "./home.ts";

export const SETUP_QUIET_MS = 5 * 60_000;

/** The setup quiet limit: SETUP_QUIET_MS, or GUILD_SETUP_QUIET_MS (tests only) when it is a number of milliseconds above 0. */
export function setupQuietMs(): number {
  const raw = process.env.GUILD_SETUP_QUIET_MS;
  const ms = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(ms) && ms > 0 ? ms : SETUP_QUIET_MS;
}

/** The settings a boxed setup gets so that a stalled download fails fast instead of hanging (npm fetch timeout, retries and their waits; pip's timeout). */
export const SETUP_NETWORK_ENV: NodeJS.ProcessEnv = {
  npm_config_fetch_timeout: "60000",
  npm_config_fetch_retries: "3",
  npm_config_fetch_retry_mintimeout: "5000",
  npm_config_fetch_retry_maxtimeout: "30000",
  PIP_DEFAULT_TIMEOUT: "60",
};

/** A running quiet timer: `poke` on every piece of output, `clear` at the end, `result` for what the finished program reports. */
export type QuietWatch = { poke: () => void; clear: () => void; result: () => { quiet?: number } };

/** A quiet timer of `ms` (none when `ms` is undefined) that calls `onQuiet` once when `poke` has not been called for that long. */
export function quietWatch(ms: number | undefined, onQuiet: () => void): QuietWatch {
  let timer: NodeJS.Timeout | undefined;
  let fired = false;
  const arm = () => {
    clearTimeout(timer);
    timer = ms === undefined ? undefined : setTimeout(() => {
      fired = true;
      onQuiet();
    }, ms);
  };
  arm();
  return { poke: () => { if (!fired) arm(); }, clear: () => clearTimeout(timer), result: () => (fired && ms !== undefined ? { quiet: ms } : {}) };
}

/** What a program did: its exit status (or the signal that ended it), its output (stdout, then stderr), and why it could not start. */
export type Exec = { status: number | null; signal: string | null; output: string; error?: string; timedOut?: number; quiet?: number };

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
  /** Stop the group when the program prints nothing new for this long (the result then has `quiet`); implies a group. */
  quietMs?: number;
  log?: (text: string) => void;
  onSpawn?: (child: ChildProcess) => void;
  /** Stop the group when the program's own process exits, so what it left running ends too (the pipes then close). */
  stopGroupOnExit?: boolean;
  /** Text written to the program's stdin (then closed); without it stdin is empty. */
  input?: string;
};

/** Characters of each output stream kept in memory (the last ones): what a Gate report quotes, 1 MB at most. */
export const KEEP_OUTPUT = 1024 * 1024;

/** The last KEEP_OUTPUT characters of a stream, with the new piece added (trimming any broken leading UTF-16 low surrogate). */
export const keepTail = (kept: string, piece: string): string => {
  const all = kept + piece;
  if (all.length <= KEEP_OUTPUT) return all;
  let sliced = all.slice(-KEEP_OUTPUT);
  const first = sliced.charCodeAt(0);
  if (first >= 0xdc00 && first <= 0xdfff) sliced = sliced.slice(1);
  return sliced;
};

/**
 * Run a program to its end, in `cwd`, with `env`. Never rejects: a program that cannot start says why in
 * `error`, and a group-run program is not started at all once guild run is interrupted. Its stdin is empty unless `opts.input` is given.
 * Its output goes to `opts.log` as it arrives; `output` keeps only the last KEEP_OUTPUT characters of each
 * stream (stdout, then stderr). At `timeoutMs` its group is stopped and `timedOut` says how long was allowed.
 */
export function exec(file: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, opts: ExecOptions = {}): Promise<Exec> {
  return new Promise((done) => {
    const group = opts.detached === true || opts.timeoutMs !== undefined || opts.quietMs !== undefined;
    if (group && interrupted()) {
      done({ status: null, signal: null, output: "", error: "guild run was interrupted" });
      return;
    }
    let child: ChildProcess;
    try {
      child = spawn(file, args, { cwd, env, detached: group, stdio: [opts.input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
    } catch (err) {
      done({ status: null, signal: null, output: "", error: errorMessage(err) });
      return;
    }
    if (group) trackGroup(child);
    if (opts.input !== undefined) child.stdin?.on("error", () => undefined).end(opts.input);
    opts.onSpawn?.(child);
    let stdout = "";
    let stderr = "";
    let fired = false;
    const stopChild = () => { if (child.pid !== undefined) void stopGroup(child.pid); };
    const timer = opts.timeoutMs === undefined ? undefined : setTimeout(() => { fired = true; stopChild(); }, opts.timeoutMs);
    const watch = quietWatch(opts.quietMs, stopChild);
    /** The group stop started when the leader exits (stopGroupOnExit): the result waits for it, so nothing it left is still running. */
    let stopped: Promise<void> | undefined;
    const finish = (result: Exec) => {
      clearTimeout(timer);
      watch.clear();
      if (group) untrackGroup(child);
      const out = { ...result, ...(fired && opts.timeoutMs !== undefined ? { timedOut: opts.timeoutMs } : {}), ...watch.result() };
      if (stopped === undefined) done(out);
      else void stopped.then(() => done(out));
    };
    child.stdout?.setEncoding("utf8").on("data", (d: string) => {
      stdout = keepTail(stdout, d); watch.poke();
      opts.log?.(d);
    });
    child.stderr?.setEncoding("utf8").on("data", (d: string) => {
      stderr = keepTail(stderr, d); watch.poke();
      opts.log?.(d);
    });
    child.on("exit", () => {
      if (opts.stopGroupOnExit === true && child.pid !== undefined) stopped = stopGroup(child.pid);
    });
    child.on("error", (err) => finish({ status: null, signal: null, output: stdout + stderr, error: err.message }));
    child.on("close", (status, signal) => finish({ status, signal, output: stdout + stderr }));
  });
}

/** Run a program synchronously through the process door. */
export function runSync(file: string, args: string[], options?: SpawnSyncOptionsWithBufferEncoding): SpawnSyncReturns<Buffer>;
export function runSync(file: string, args: string[], options: SpawnSyncOptionsWithStringEncoding): SpawnSyncReturns<string>;
export function runSync(file: string, args: string[], options?: SpawnSyncOptions): SpawnSyncReturns<string | Buffer> {
  return spawnSync(file, args, options);
}

/** Run a program with inherited stdio and resolve with its exit code (or error), optionally stopping its group after `timeoutMs`. */
export function spawnInherit(file: string, args: string[], env: NodeJS.ProcessEnv, timeoutMs?: number): Promise<{ status: number | null; error?: Error }> {
  return new Promise((done) => {
    const useGroup = timeoutMs !== undefined;
    const child = spawn(file, args, { stdio: "inherit", env, detached: useGroup });
    if (useGroup) trackGroup(child);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (res: { status: number | null; error?: Error }): void => {
      if (timer !== undefined) clearTimeout(timer);
      if (useGroup) untrackGroup(child);
      done(res);
    };
    if (timeoutMs !== undefined) {
      timer = setTimeout(() => {
        if (child.pid !== undefined) void stopGroup(child.pid);
      }, timeoutMs);
    }
    child.on("error", (error) => finish({ status: null, error }));
    child.on("exit", (status) => finish({ status }));
  });
}

/** Whether `dir` contains an executable file named `name`. */
function hasExecutable(dir: string, name: string): boolean {
  if (!dir) return false;
  try {
    accessSync(join(dir, name), constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Ensure the directory containing `tasks-axi` is present on `env.PATH` when available
 * on `hostPath` or in `fallbackDirs` (defaulting to `GUILD_TASKS_AXI`, `HOME_ROOT`, and `PACKAGE_ROOT` `.bin`).
 */
export function ensureTasksAxiOnPath(
  env: NodeJS.ProcessEnv,
  hostPath: string | undefined = process.env.PATH,
  fallbackDirs?: readonly string[],
): NodeJS.ProcessEnv {
  const currentDirs = (env.PATH ?? "").split(delimiter).filter(Boolean);
  if (currentDirs.some((dir) => hasExecutable(dir, "tasks-axi"))) return env;
  const candidates = [
    ...(hostPath ?? "").split(delimiter),
    ...(fallbackDirs ?? [
      process.env.GUILD_TASKS_AXI ? dirname(process.env.GUILD_TASKS_AXI) : "",
      join(HOME_ROOT, "node_modules", ".bin"),
      join(PACKAGE_ROOT, "node_modules", ".bin"),
    ]),
  ];
  const foundDir = candidates.find((dir) => hasExecutable(dir, "tasks-axi"));
  if (!foundDir || currentDirs.includes(foundDir)) return env;
  return { ...env, PATH: [...currentDirs, foundDir].join(delimiter) };
}

/**
 * The Runner's own environment without its GUILD_* and VERIFY_* keys (STUB_* test
 * hooks pass through), with `tasks-axi`'s directory added to PATH when found.
 * A Worker or Verifier adds only what its step gives it.
 */
export function inheritedEnv(): NodeJS.ProcessEnv {
  return ensureTasksAxiOnPath(Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GUILD|VERIFY)_/.test(key))));
}

/** A timeout's span as the Gate reports it: "30 min" for whole minutes, else milliseconds. */
const span = (ms: number): string => (ms % 60_000 === 0 ? `${ms / 60_000} min` : `${ms} ms`);

/** One line for a failed program: "exit 3", "signal SIGKILL", "timed out after 30 min", or why it could not start. */
export function howItEnded(e: Exec): string {
  if (e.timedOut !== undefined) return `timed out after ${span(e.timedOut)}`;
  if (e.quiet !== undefined) return `printed nothing for ${span(e.quiet)} (stopped)`;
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
export async function gitIn(checkout: string, trusted: string | undefined, args: string[], opts: ExecOptions = {}): Promise<Exec> {
  if (trusted === undefined) return { status: null, signal: null, output: "", error: `${checkout}/.git is not the Project's git folder, so git is not run there` };
  const command = gitUntrustedCopy(checkout, trusted, args);
  if ("refused" in command) return { status: null, signal: null, output: "", error: command.refused };
  return exec(command.file, command.args, checkout, command.env, opts);
}

/** Git in the Project's main clone: stdout trimmed, or undefined when git fails. */
async function git(projectDir: string, args: string[]): Promise<string | undefined> {
  const r = await gitIn(projectDir, trustedGitDir(projectDir), args);
  return r.status === 0 && r.error === undefined ? r.output.trim() : undefined;
}

/** How long `git fetch` of the Project's `origin` may take before it is stopped and the Ticket Blocks: 2 minutes. */
const FETCH_TIMEOUT_MS = 2 * 60_000;

/** The base a Ticket starts from: its commit and the ref it was read from, or why there is none. */
export type Base = { commit: string; ref: string } | { error: string };

/**
 * Fetch `origin` in `projectDir` when it is a trusted git repo with `remote.origin.url` set (fetch only, through
 * git-safe.ts, with the Home's login `gh auth git-credential` so a private repo works). Returns whether `origin` is
 * configured and any fetch error so callers never fall back to a stale `origin/main`.
 */
export async function fetchOrigin(projectDir: string): Promise<{ hasOrigin: boolean; error?: string }> {
  const trusted = trustedGitDir(projectDir);
  if (trusted === undefined) return { hasOrigin: false };
  const origin = await git(projectDir, ["config", "--get", "remote.origin.url"]);
  if (origin === undefined || origin === "") return { hasOrigin: false };
  const fetched = await gitIn(projectDir, trusted, ["-c", "credential.helper=!gh auth git-credential", "fetch", "--quiet", "--no-tags", "origin"], { timeoutMs: FETCH_TIMEOUT_MS });
  if (fetched.status !== 0 || fetched.error !== undefined) {
    return { hasOrigin: true, error: `could not fetch origin in ${projectDir}: ${reasonTail(fetched.output || howItEnded(fetched))}` };
  }
  return { hasOrigin: true };
}

/**
 * The commit a Ticket starts from (ticket 16), read in the Master's copy: when the Project has an `origin` remote, `origin` is
 * fetched first (fetch only, through git-safe.ts, with the Home's login `gh auth git-credential` so a private repo works) and
 * the base is `origin/main`; a fetch that fails Blocks the Ticket rather than
 * start it from a stale main. Without an `origin` remote, or without an `origin/main`, the base is the local `main`.
 */
export async function baseOf(projectDir: string): Promise<Base> {
  const fetched = await fetchOrigin(projectDir);
  if (fetched.error !== undefined) return { error: fetched.error };
  for (const ref of fetched.hasOrigin ? ["refs/remotes/origin/main", "refs/heads/main"] : ["refs/heads/main"]) {
    const commit = await git(projectDir, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
    if (commit !== undefined) return { commit, ref };
  }
  return { error: `no Project with a main branch at ${projectDir}` };
}

/** Whether the Master's copy has a local branch with this name. */
export async function branchExists(projectDir: string, branch: string): Promise<boolean> {
  return (await git(projectDir, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`])) !== undefined;
}

/** Whether the Project's `origin` has a branch with this name right now (`ls-remote`, the URL on the command line, the Home's login); true, false (also when there is no `origin`), or why it could not be told. */
export async function remoteBranchExists(projectDir: string, branch: string): Promise<boolean | { error: string }> {
  const url = await git(projectDir, ["config", "--get", "remote.origin.url"]);
  if (url === undefined || url === "") return false;
  const r = await gitIn(projectDir, trustedGitDir(projectDir), ["-c", "credential.helper=!gh auth git-credential", "ls-remote", "--heads", "--", url, `refs/heads/${branch}`], { timeoutMs: FETCH_TIMEOUT_MS });
  if (r.status !== 0 || r.error !== undefined) return { error: `could not look for ${branch} on origin: ${reasonTail(r.output || howItEnded(r))}` };
  return r.output.split("\n").some((l) => l.trim().split(/\s+/)[1] === `refs/heads/${branch}`);
}

/**
 * Clone the Master's copy into `copy` so that the two share nothing: copied files, no hard links and no alternates
 * (`--no-hardlinks`; a copy that ends up with an alternates file is refused), with branch `branch` at `base` (or `base` itself,
 * detached, when there is no branch: red-on-base's checkout). The clone's own
 * `origin` (the Master's copy) is removed. Git runs only in the Master's copy and in the fresh folder git itself just made,
 * before any boxed code has touched it. Returns why that failed, or undefined.
 */
export async function addCopy(projectDir: string, branch: string | undefined, base: string, copy: string): Promise<string | undefined> {
  const failed = (what: string, r: Exec) => `${what} failed: ${(r.output || r.error || howItEnded(r)).trim()}`;
  const ok = (r: Exec) => r.status === 0 && r.error === undefined;
  if (lstatSync(copy, { throwIfNoEntry: false }) !== undefined) return `${copy} already exists (a link, a file or a folder), so nothing is cloned there`;
  const cloned = await gitIn(projectDir, trustedGitDir(projectDir), ["clone", "--quiet", "--no-checkout", "--no-hardlinks", "--", projectDir, copy]);
  if (!ok(cloned)) return failed("git clone", cloned);
  if (existsSync(join(copy, ".git", "objects", "info", "alternates"))) return `the copy ${copy} shares objects with another repo (alternates), so it is not used`;
  const trusted = trustedGitDir(copy);
  for (const key of ["user.name", "user.email"]) {
    const value = await git(projectDir, ["config", "--local", "--get", key]);
    if (value === undefined || value === "") continue;
    const set = await gitIn(copy, trusted, ["config", "--local", key, value]);
    if (!ok(set)) return failed("git config", set);
  }
  const onBase = branch === undefined ? ["checkout", "--quiet", "--detach", base] : ["checkout", "--quiet", "-b", branch, base];
  for (const args of [onBase, ["remote", "remove", "origin"]]) {
    const r = await gitIn(copy, trusted, args);
    if (!ok(r)) return failed(`git ${args[0]}`, r);
  }
  return undefined;
}

/**
 * Commit any uncommitted changes left in `copy` inside the Box (ADR 0008, after a hard stop when the Gate passes).
 * Never runs host git in `copy`; returns the failure reason, or undefined when clean or committed.
 */
export async function commitCopyBoxed(copy: string, attempt: number, homes: StepHomes): Promise<string | undefined> {
  if (boxBinary() === undefined) return boxMissingMessage();
  const script =
    'if [ -n "$(git status --porcelain)" ]; then git -c core.hooksPath=/dev/null -c user.name=Guildhall -c user.email=guild@local add -A && { git diff --cached --quiet || git -c core.hooksPath=/dev/null -c user.name=Guildhall -c user.email=guild@local commit -m "$1"; }; fi';
  const boxed = boxedCommand(
    ["sh", "-c", script, "_", `Commit changes from attempt ${attempt}`],
    projectBinds(copy),
    copy,
    inheritedEnv(),
    { home: newHome(homes), ...stepCaches(homes) },
  );
  const res = await exec(boxed.file, boxed.args, copy, boxed.env, { detached: true, timeoutMs: gateStepTimeoutMs(), stopGroupOnExit: true });
  if (res.status === 0 && res.error === undefined) return undefined;
  return `could not commit changes from attempt ${attempt} in the Box (${howItEnded(res)}): ${reasonTail(res.output)}`;
}
