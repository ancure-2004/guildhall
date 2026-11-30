/**
 * Boxed Worker launch, Rails hooks, login checks, and process-group control (day-3 ticket 08, day-4 tickets 07, 16, 17).
 * Shared by both Ticket Attempts (runner/ticket.ts) and Review rounds (runner/review.ts): writes hooks, streams worker.log,
 * stops the process group after HARD_STOP_GRACE_MS, cleans up agy state copies, checks fingerprint alarm, interrupt, and login,
 * and reads the Worker's turn count.
 */
import type { ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { removeAgyCopies } from "../../../adapters/agy/agy-state.ts";
import { hideWorkerHooks, writeAgyWorkerHooks } from "../../../adapters/agy/install.ts";
import { loginExpired, loginFolder, loginLine, LOGIN_MISSING_EXIT, tokenProblem } from "../../../adapters/agy/login.ts";
import { InstallLog } from "../../../adapters/install-log.ts";
import { errorMessage } from "../errors.ts";
import { trustedGitDir } from "../git-safe.ts";
import { HOME_ROOT } from "../home-root.ts";
import { interrupted, stopGroup, STOPPED_REASON } from "../process-group.ts";
import { stateDir } from "../state.ts";
import { hardStopped, readTurns } from "../turn-budget.ts";
import { raiseAlarmIfChanged, type Alarm } from "./alarm.ts";
import { appendLog, closeLog, openLogIn } from "./state.ts";
import { exec, type Exec } from "./steps.ts";

/** How long a Worker may keep running after its turn-stop marker appears before the Runner stops it (one minute). */
export const HARD_STOP_GRACE_MS = 60_000;

/** How often the Runner checks the turn-stop marker of each running Worker. */
const POLL_MS = 1_000;

/** The grace period: HARD_STOP_GRACE_MS, or GUILD_HARD_STOP_GRACE_MS (tests) when it is a number of milliseconds. */
export function hardStopGraceMs(): number {
  const raw = process.env.GUILD_HARD_STOP_GRACE_MS;
  const ms = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(ms) && ms >= 0 ? ms : HARD_STOP_GRACE_MS;
}

/** Put the Rails into the Ticket's copy (no git runs there); the reason it could not, or undefined. */
export function writeHooks(copy: string): string | undefined {
  const log = new InstallLog();
  try {
    writeAgyWorkerHooks({ homeRoot: HOME_ROOT, copy: true }, copy, log);
  } catch (err) {
    return errorMessage(err);
  }
  return log.conflicts[0];
}

/** Hide the Rails file from git in a copy just made, before any boxed code has touched it; the reason it could not, or undefined. */
export function hideHooks(copy: string): string | undefined {
  const gitDir = trustedGitDir(copy);
  if (gitDir === undefined) return `${copy}/.git is not a folder`;
  try {
    hideWorkerHooks(copy, gitDir, new InstallLog());
  } catch (err) {
    return errorMessage(err);
  }
  return undefined;
}

/** The Guild login folder the Workers this Runner starts read, as GUILD_LOGIN_DIR. */
export function loginDir(): string {
  return loginFolder(stateDir());
}

/** The Block line when a Worker could not log in, or undefined when it did. */
export function loginProblem(status: number | null, logFile: string): string | undefined {
  if (status === LOGIN_MISSING_EXIT) return loginLine(loginDir(), tokenProblem(loginDir()) ?? "is missing");
  if (status === null || status === 0) return undefined;
  const log = existsSync(logFile) ? readFileSync(logFile, "utf8") : "";
  if (loginExpired(log)) return loginLine(loginDir(), "has expired");
  return undefined;
}

/** Watch one Worker's turn-stop marker, and stop its group once the grace period has passed after the marker. */
function watchStop(workerStateDir: string, child: ChildProcess): { stop(): Promise<void> } {
  const pid = child.pid;
  const exited = () => child.exitCode !== null || child.signalCode !== null;
  let killing: Promise<void> | undefined;
  let grace: NodeJS.Timeout | undefined;
  const poll = setInterval(() => {
    if (grace !== undefined || !hardStopped(workerStateDir)) return;
    grace = setTimeout(() => {
      if (!exited() && pid !== undefined) killing = stopGroup(pid);
    }, hardStopGraceMs());
  }, POLL_MS);
  return {
    async stop() {
      clearInterval(poll);
      clearTimeout(grace);
      await killing;
    },
  };
}

/** Run one Worker (an Adapter) in `cwd` with `env`, in its own process group, its output going to `log` as it arrives. */
export async function runWorker(file: string, cwd: string, env: NodeJS.ProcessEnv, workerStateDir: string, log: (text: string) => void): Promise<Exec> {
  const watches: Array<{ stop(): Promise<void> }> = [];
  const worker = await exec(file, [], cwd, env, {
    detached: true,
    stopGroupOnExit: true,
    log,
    onSpawn: (child) => watches.push(watchStop(workerStateDir, child)),
  });
  await Promise.all(watches.map((w) => w.stop()));
  return worker;
}

/** Inputs to run one boxed Worker (Ticket Attempt or Review round). */
export type BoxedWorkerInput = {
  adapter: string;
  copy: string;
  dir: string;
  env: NodeJS.ProcessEnv;
  ticket: string;
  alarm: Alarm;
  alarmWhen: string;
  say: (line: string) => void;
  afterCleanup?: () => void;
};

/** Outcome of one boxed Worker run: either a stop before completion (hooks, alarm, interrupt, login, adapter start error) or the exited process + turns. */
export type BoxedWorkerResult =
  | { kind: "stopped"; end: string; reason: string; budget: { used: number; hardStopped: boolean }; logFile: string }
  | { kind: "exited"; worker: Exec; budget: { used: number; hardStopped: boolean }; logFile: string };

/**
 * Run one Worker in the Ticket's copy: write hooks, stream worker.log, enforce hard-stop grace, clean up agy state copies,
 * read turn budget, and check alarm, interrupt, adapter error, and Guild login.
 */
export async function runBoxedWorker(input: BoxedWorkerInput): Promise<BoxedWorkerResult> {
  const logFile = join(input.dir, "worker.log");
  const zeroBudget = { used: 0, hardStopped: false };
  const hooks = writeHooks(input.copy);
  if (hooks !== undefined) return { kind: "stopped", end: "gate blocked", reason: `worker hooks: ${hooks}`, budget: zeroBudget, logFile };

  const fd = openLogIn(input.dir);
  const workerState = join(input.dir, "state");
  const worker = await runWorker(input.adapter, input.copy, input.env, workerState, (text) => appendLog(fd, text)).finally(() => closeLog(fd));
  removeAgyCopies(input.dir);
  input.afterCleanup?.();
  const budget = readTurns(workerState);

  const alarm = raiseAlarmIfChanged(input.alarm, input.ticket, input.say, input.alarmWhen);
  if (alarm !== undefined) return { kind: "stopped", end: "alarm", reason: alarm, budget, logFile };
  if (interrupted()) return { kind: "stopped", end: "interrupted", reason: STOPPED_REASON, budget, logFile };
  if (worker.error !== undefined) return { kind: "stopped", end: "adapter could not start", reason: `the Adapter could not start: ${worker.error}`, budget, logFile };
  const login = loginProblem(worker.status, logFile);
  if (login !== undefined) return { kind: "stopped", end: "login", reason: login, budget, logFile };
  return { kind: "exited", worker, budget, logFile };
}
