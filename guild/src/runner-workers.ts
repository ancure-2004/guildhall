/**
 * The Worker processes the Runner runs (day-3 ticket 08 follow-up). Each Adapter runs in its own process
 * group (detached), so its children go with it. While it runs, the Runner polls its Attempt's turn-stop
 * marker (turn-budget.ts): once the marker appears and the Worker has not exited within HARD_STOP_GRACE_MS,
 * the whole group is stopped: SIGTERM, then SIGKILL 5 s later if any of it is still alive. stopAllWorkers
 * does the same for every Worker still running when `guild run` is interrupted. This module writes no records.
 * GUILD_HARD_STOP_GRACE_MS overrides the grace period, for tests only (the Worker never sees it: GUILD_* is stripped).
 */
import type { ChildProcess } from "node:child_process";
import { exec, type Exec } from "./runner-steps.ts";
import { hardStopped } from "./turn-budget.ts";

/** How long a Worker may keep running after its turn-stop marker appears before the Runner stops it (one minute). */
export const HARD_STOP_GRACE_MS = 60_000;

/** How long after SIGTERM the group gets before SIGKILL. */
const KILL_AFTER_MS = 5_000;

/** How often the Runner checks the turn-stop marker of each running Worker. */
const POLL_MS = 1_000;

/** How often a stopped group is checked for being gone. */
const CHECK_MS = 100;

/** Every Worker child still running, so an interrupted `guild run` can stop them. */
const running = new Set<ChildProcess>();

/** Set once `guild run` is interrupted: no Worker starts after it, and each Ticket in flight is left for the next run. */
let stopping = false;

/** Whether `guild run` was interrupted (stopAllWorkers has begun). */
export function interrupted(): boolean {
  return stopping;
}

/** The grace period: HARD_STOP_GRACE_MS, or GUILD_HARD_STOP_GRACE_MS (tests) when it is a number of milliseconds. */
export function hardStopGraceMs(): number {
  const raw = process.env.GUILD_HARD_STOP_GRACE_MS;
  const ms = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(ms) && ms >= 0 ? ms : HARD_STOP_GRACE_MS;
}

/** Send a signal to a whole process group (the Worker's pid, which leads it); a group already gone is not an error. */
function signalGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {
    return;
  }
}

/** Whether any process of the group is still alive (a probe; EPERM still means one is). */
function groupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Stop a group: SIGTERM, then SIGKILL when something of it is still alive KILL_AFTER_MS later. */
async function stopGroup(pid: number): Promise<void> {
  signalGroup(pid, "SIGTERM");
  const deadline = Date.now() + KILL_AFTER_MS;
  while (groupAlive(pid)) {
    if (Date.now() >= deadline) {
      signalGroup(pid, "SIGKILL");
      return;
    }
    await new Promise((done) => setTimeout(done, CHECK_MS));
  }
}

/** One Worker's watch: stop() ends it, and resolves once a stop of its group that started is over. */
type WorkerWatch = { stop(): Promise<void> };

/** Watch one Worker's turn-stop marker in its state folder, and stop its group once the grace period has passed after the marker. */
function watchWorker(stateDir: string, child: ChildProcess): WorkerWatch {
  const pid = child.pid;
  const exited = () => child.exitCode !== null || child.signalCode !== null;
  let killing: Promise<void> | undefined;
  let grace: NodeJS.Timeout | undefined;
  const poll = setInterval(() => {
    if (grace !== undefined || !hardStopped(stateDir)) return;
    grace = setTimeout(() => {
      if (!exited() && pid !== undefined) killing = stopGroup(pid);
    }, hardStopGraceMs());
  }, POLL_MS);
  return {
    async stop() {
      clearInterval(poll);
      clearTimeout(grace);
      await killing;
      running.delete(child);
    },
  };
}

/**
 * Run one Worker (an Adapter) in `cwd` with `env`, in its own process group, its output going to `log` as
 * it arrives. Resolves with how it ended (exec's Exec) once it has exited and any stop of its group is over.
 * `stateDir` is the Worker's GUILD_STATE, whose turn-stop marker the Runner watches.
 */
export async function runWorker(file: string, cwd: string, env: NodeJS.ProcessEnv, stateDir: string, log: (text: string) => void): Promise<Exec> {
  if (stopping) return { status: null, signal: null, output: "", error: "guild run was interrupted" };
  const watches: WorkerWatch[] = [];
  const worker = await exec(file, [], cwd, env, {
    detached: true,
    log,
    onSpawn: (child) => {
      running.add(child);
      watches.push(watchWorker(stateDir, child));
    },
  });
  await Promise.all(watches.map((w) => w.stop()));
  return worker;
}

/** Stop every Worker still running (`guild run` was interrupted): each group gets SIGTERM, then SIGKILL if needed. */
export async function stopAllWorkers(): Promise<void> {
  stopping = true;
  await Promise.all([...running].flatMap((child) => (child.pid === undefined ? [] : [stopGroup(child.pid)])));
}
