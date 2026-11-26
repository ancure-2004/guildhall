/**
 * A Worker process under the Runner (day-3 ticket 08 follow-up). The Adapter runs in its own process group
 * (exec, detached), so its children go with it. While it runs, the Runner polls its Attempt's turn-stop
 * marker (turn-budget.ts): once the marker appears and the Worker has not exited within HARD_STOP_GRACE_MS,
 * its group is stopped (process-group.ts: SIGTERM, then SIGKILL 5 s later if anything is still alive). When the
 * Worker exits, its group is stopped too, so nothing it started outlives it (day-4 ticket 07; a process that
 * escapes its group with setsid is the Box's job, ticket 14).
 * GUILD_HARD_STOP_GRACE_MS overrides the grace period, for tests only (the Worker never sees it: GUILD_* is
 * stripped). This module writes no records.
 */
import type { ChildProcess } from "node:child_process";
import { stopGroup } from "./process-group.ts";
import { exec, type Exec } from "./runner-steps.ts";
import { hardStopped } from "./turn-budget.ts";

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

/** Watch one Worker's turn-stop marker, and stop its group once the grace period has passed after the marker. */
function watchStop(stateDir: string, child: ChildProcess): { stop(): Promise<void> } {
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
    },
  };
}

/**
 * Run one Worker (an Adapter) in `cwd` with `env`, in its own process group, its output going to `log` as it
 * arrives. Resolves with how it ended once it has exited and any stop of its group is over. `stateDir` is the
 * Worker's GUILD_STATE, whose turn-stop marker the Runner watches.
 */
export async function runWorker(file: string, cwd: string, env: NodeJS.ProcessEnv, stateDir: string, log: (text: string) => void): Promise<Exec> {
  const watches: Array<{ stop(): Promise<void> }> = [];
  const worker = await exec(file, [], cwd, env, {
    detached: true,
    /** Stops whatever the Worker left running (a background server, say) the moment the Worker exits (day-4 ticket 07). */
    stopGroupOnExit: true,
    log,
    onSpawn: (child) => watches.push(watchStop(stateDir, child)),
  });
  await Promise.all(watches.map((w) => w.stop()));
  return worker;
}
