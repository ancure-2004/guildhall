/**
 * Interactive child process execution for Cloud Workers (day-6 ticket C2-1b; ADR 0009).
 * Starts a program in its own process group, streams output to a callback, writes to
 * the process's input, and stops its process group with SIGTERM and SIGKILL.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { errorMessage } from "../config/errors.ts";
import { stopGroup, trackGroup, untrackGroup } from "../sandbox/process-group.ts";

/** An interactive process running in its own process group. */
export type InteractiveProcess = {
  write: (text: string) => void;
  stop: () => Promise<void>;
  done: Promise<{ status: number | null; signal: string | null; error?: string }>;
};

/** Options for starting an interactive process. */
export type InteractiveOptions = {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  onData: (data: string) => void;
};

/**
 * Start a program under its own process group, streaming output to `opts.onData`.
 * Its stdin is writable via `write()`, its group stoppable via `stop()`,
 * and its completion observable via `done`.
 */
export function startInteractive(file: string, args: string[], opts: InteractiveOptions): InteractiveProcess {
  let child: ChildProcess;
  try {
    child = spawn(file, args, {
      cwd: opts.cwd,
      env: opts.env,
      detached: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
  } catch (err) {
    return {
      write: () => undefined,
      stop: () => Promise.resolve(),
      done: Promise.resolve({ status: null, signal: null, error: errorMessage(err) }),
    };
  }
  trackGroup(child);
  child.stdout?.setEncoding("utf8").on("data", (chunk: string) => opts.onData(chunk));
  child.stderr?.setEncoding("utf8").on("data", (chunk: string) => opts.onData(chunk));
  const done = new Promise<{ status: number | null; signal: string | null; error?: string }>((resolve) => {
    child.on("error", (err) => {
      untrackGroup(child);
      resolve({ status: null, signal: null, error: errorMessage(err) });
    });
    child.on("exit", (status, signal) => {
      untrackGroup(child);
      resolve({ status, signal });
    });
  });
  return {
    write: (text: string) => {
      child.stdin?.write(text);
    },
    stop: async () => {
      if (child.pid !== undefined) {
        await stopGroup(child.pid);
      }
    },
    done,
  };
}
