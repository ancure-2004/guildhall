/** Whether a pid is a live guild process, the test for the holder of the Runner claim (runner.json) and of the Verifier queue lock (runner-state.ts). Reads only. */
import { readFileSync } from "node:fs";

/** Whether a process with this pid exists (a signal 0 probe; EPERM still means it exists). */
function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Whether the pid is still a guild process. Linux: /proc/<pid>/cmdline must name guild,
 * so a pid reused by another program does not count; without a readable /proc, the pid alone decides.
 */
function isGuildProcess(pid: number): boolean {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("guild");
  } catch {
    return true;
  }
}

/** Whether the pid is a live guild process: the test for a Runner's or a Verifier lock's holder. */
export function isLiveGuild(pid: number): boolean {
  return pidAlive(pid) && isGuildProcess(pid);
}
