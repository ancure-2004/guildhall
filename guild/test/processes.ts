/**
 * Stray-process control for the tests. Every process a test starts through the harness carries
 * HARNESS_TEST_TAG in its environment, and its children inherit it (the Runner's Workers and Gate steps too:
 * only GUILD_ and VERIFY_ keys are stripped). When a test ends, however it ends, the processes with its tag
 * are stopped with their descendants and their process groups. Linux only: the sweep reads /proc.
 */
import { spawn, spawnSync, type ChildProcess, type SpawnOptions, type SpawnSyncOptions, type SpawnSyncReturns } from "node:child_process";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { constants } from "node:os";
import { test as nodeTest, type TestContext } from "node:test";

export { beforeEach } from "node:test";

const TAG_VAR = "HARNESS_TEST_TAG";

/** The time limit per test, in ms (HARNESS_TEST_TIMEOUT_MS overrides it): a hung test fails after this. */
const TEST_TIMEOUT_MS = Number(process.env.HARNESS_TEST_TIMEOUT_MS) || 60_000;

/** The tag of the test a call is made in. */
const scope = new AsyncLocalStorage<string>();
let counter = 0;

/** This process's tag for processes started outside any test; its prefix marks every tag this process made. */
const processTag = `${process.pid}:shared`;

/** The tag a process started now carries: its test's, else this process's. */
function currentTag(): string {
  return scope.getStore() ?? processTag;
}

/** An environment with the current tag added (the environment of the process when `env` is not given). */
function tagged(env: NodeJS.ProcessEnv | undefined): NodeJS.ProcessEnv {
  return { ...(env ?? process.env), [TAG_VAR]: currentTag() };
}

/** Start a child process without waiting for it. It carries the current tag, so it is stopped when its test ends. */
export function startProcess(file: string, args: string[], opts: SpawnOptions = {}): ChildProcess {
  return spawn(file, args, { ...opts, env: tagged(opts.env) });
}

/** Run a child process to its end. It carries the current tag, so no process it leaves behind survives its test. */
export function runSync(file: string, args: string[], opts: SpawnSyncOptions = {}): SpawnSyncReturns<string> {
  return spawnSync(file, args, { ...opts, env: tagged(opts.env) }) as SpawnSyncReturns<string>;
}

/**
 * node:test's test, with the time limit and the sweep: the processes a test started are stopped when it ends,
 * whether it passed, failed or timed out (a timed-out test's body may still be running, so the sweep is an
 * `after` hook, which node runs on timeout too).
 */
export function test(name: string, fn: (t: TestContext) => unknown): void {
  void nodeTest(name, { timeout: TEST_TIMEOUT_MS }, async (t) => {
    const tag = `${process.pid}:${++counter}:${randomBytes(3).toString("hex")}`;
    t.after(() => sweep((entry) => entry === `${TAG_VAR}=${tag}`));
    await scope.run(tag, () => fn(t));
  });
}

/** Whatever this process still tagged when it exits (a signal, a Ctrl-C, or a failed run) is stopped too. */
process.on("exit", () => sweep((entry) => entry.startsWith(`${TAG_VAR}=${process.pid}:`)));
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => process.exit(128 + constants.signals[signal]));
}

type Proc = { pid: number; ppid: number; pgid: number; env: string[] };

/** Every process listed in /proc, with its parent, its group and its environment (none off Linux). */
function processTable(): Proc[] {
  let names: string[];
  try {
    names = readdirSync("/proc");
  } catch {
    return [];
  }
  const table: Proc[] = [];
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const stat = readFileSync(`/proc/${name}/stat`, "utf8");
      const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      const env = readFileSync(`/proc/${name}/environ`, "utf8").split("\0");
      table.push({ pid: Number(name), ppid: Number(fields[1]), pgid: Number(fields[2]), env });
    } catch {
      continue;
    }
  }
  return table;
}

/** Send a signal to a pid or a group (a negative pid); one that is already gone is not an error. */
function signal(target: number): void {
  try {
    process.kill(target, "SIGKILL");
  } catch {
    return;
  }
}

/**
 * Stop every process with a matching tag entry, its descendants, and each one's process group, except this
 * process's own group (a child started without `detached` shares it).
 */
function sweep(matches: (entry: string) => boolean): void {
  const table = processTable();
  const roots = table.filter((p) => p.pid !== process.pid && p.env.some(matches));
  if (roots.length === 0) return;
  const children = new Map<number, Proc[]>();
  for (const p of table) children.set(p.ppid, [...(children.get(p.ppid) ?? []), p]);
  const victims = new Map<number, Proc>();
  const queue = [...roots];
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    if (victims.has(next.pid) || next.pid === process.pid) continue;
    victims.set(next.pid, next);
    queue.push(...(children.get(next.pid) ?? []));
  }
  const ownGroup = table.find((p) => p.pid === process.pid)?.pgid;
  for (const victim of victims.values()) {
    if (victim.pgid > 0 && victim.pgid !== ownGroup) signal(-victim.pgid);
    signal(victim.pid);
  }
}
