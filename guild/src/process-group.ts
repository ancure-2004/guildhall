/**
 * The process groups the Runner starts (day-3 tickets 08 and 09 follow-up). A Worker, and each Gate step
 * that runs Project code, runs detached in a group of its own (exec in runner/steps.ts), so stopping the
 * group takes its children too. This module tracks the groups still running and stops them: stopGroup
 * (SIGTERM, then SIGKILL KILL_AFTER_MS later if anything of the group is still alive) serves the hard stop
 * and the Gate step timeout; stopAllGroups serves an interrupted `guild run`, after which interrupted() is
 * true and no group starts. It writes no records.
 */
import type { ChildProcess } from "node:child_process";

/** How long a group gets after SIGTERM before SIGKILL. */
export const KILL_AFTER_MS = 5_000;

/** How long after SIGKILL a stopped group is waited for to be gone. */
const KILL_WAIT_MS = 2_000;

/** How often a stopped group is checked for being gone. */
const CHECK_MS = 100;

/** Every child started in its own group that has not ended yet. */
const running = new Set<ChildProcess>();

/** PIDs of tracked children that have already exited (prevents 7s zombie stall in stopGroup). */
const exited = new Set<number>();

/** Set once `guild run` is interrupted: no group starts after it. */
let stopping = false;

/** Track a child started in its own group until it ends (auto-removed on exit/close; immediately SIGKILLed if stopping). */
export function trackGroup(child: ChildProcess): void {
  if (stopping) {
    if (child.pid !== undefined) signalGroup(child.pid, "SIGKILL");
    child.kill("SIGKILL");
    return;
  }
  running.add(child);
  const markExited = (): void => {
    if (child.pid !== undefined) exited.add(child.pid);
    running.delete(child);
  };
  child.once("exit", markExited);
  child.once("close", markExited);
}

/** Stop tracking a child whose group has ended. */
export function untrackGroup(child: ChildProcess): void {
  running.delete(child);
  if (child.pid !== undefined) exited.delete(child.pid);
}

/** Reset process-group tracking state (for test isolation). */
export function resetProcessGroups(): void {
  stopping = false;
  running.clear();
  exited.clear();
}

/** The reason a Ticket is Blocked with when the Runner stopped while it was in flight (an interrupt, or a Runner that died). */
export const STOPPED_REASON = "the Runner stopped while this Ticket was in flight; its copy and branch are kept";

/** Whether `guild run` was interrupted (stopAllGroups has begun). */
export function interrupted(): boolean {
  return stopping;
}

/** Send a signal to a whole process group (its leader's pid); a group already gone is not an error. */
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

/**
 * Stop a group: SIGTERM, then SIGKILL once KILL_AFTER_MS has passed with something of it still alive. The
 * promise resolves once the group is gone (after SIGKILL too, for at most KILL_WAIT_MS more), so a caller that
 * waits on it knows nothing of the group is still running.
 */
export async function stopGroup(pid: number): Promise<void> {
  signalGroup(pid, "SIGTERM");
  if (exited.has(pid)) return;
  const deadline = Date.now() + KILL_AFTER_MS;
  while (!exited.has(pid) && groupAlive(pid)) {
    if (Date.now() >= deadline) {
      signalGroup(pid, "SIGKILL");
      const reaped = Date.now() + KILL_WAIT_MS;
      while (!exited.has(pid) && groupAlive(pid) && Date.now() < reaped) await new Promise((done) => setTimeout(done, CHECK_MS));
      return;
    }
    await new Promise((done) => setTimeout(done, CHECK_MS));
  }
}

/** `guild run` was interrupted: no group starts from now on, and every tracked group is stopped (SIGTERM, then SIGKILL). */
export async function stopAllGroups(): Promise<void> {
  stopping = true;
  await Promise.all([...running].flatMap((child) => (child.pid === undefined ? [] : [stopGroup(child.pid)])));
}
