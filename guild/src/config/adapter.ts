/**
 * `guild adapter install <harness>`: wire the Home into one harness.
 * `guild adapter worker-hooks <harness> <dir>`: put the Rails into one Worker's
 * folder (the Runner calls it for every Worker).
 * `guild adapter home-hooks <harness> <dir>`: put the Chief's Backlog Rail into
 * the Home's own folder (ticket 07). The harness-specific code
 * lives in the Home's `adapters/<harness>/`.
 */
import { homedir } from "node:os";
import type { Command } from "../cli.ts";
import { InstallLog } from "../../../adapters/install-log.ts";
import { installAgy, writeAgyHomeHooks, writeAgyWorkerHooks, type InstallContext, type WorkerHooksContext } from "../../../adapters/agy/install.ts";
import { installOpencode, writeOpencodeHomeHooks, writeOpencodeWorkerHooks } from "../../../adapters/opencode/install.ts";
import { installClaudeCode, writeClaudeCodeHomeHooks, writeClaudeCodeWorkerHooks } from "../../../adapters/claude-code/install.ts";
import { HOME_ROOT } from "./home-root.ts";

type Adapter = {
  install(ctx: InstallContext, log: InstallLog): void;
  /** Throws when `workerDir` can't take the hooks (e.g. not a git checkout). */
  workerHooks(ctx: WorkerHooksContext, workerDir: string, log: InstallLog): void;
  /** Throws when `homeDir` can't take the hooks (e.g. not a git checkout). */
  homeHooks(ctx: WorkerHooksContext, homeDir: string, log: InstallLog): void;
};

const ADAPTERS: Record<string, Adapter> = {
  agy: { install: installAgy, workerHooks: writeAgyWorkerHooks, homeHooks: writeAgyHomeHooks },
  opencode: { install: installOpencode, workerHooks: writeOpencodeWorkerHooks, homeHooks: writeOpencodeHomeHooks },
  "claude-code": { install: installClaudeCode, workerHooks: writeClaudeCodeWorkerHooks, homeHooks: writeClaudeCodeHomeHooks },
};

const harnesses = Object.keys(ADAPTERS).join("|");
const USAGE = `usage: guild adapter install <${harnesses}> | guild adapter worker-hooks <${harnesses}> <worker-dir> | guild adapter home-hooks <${harnesses}> <home-dir>`;

type Request = { verb: "install"; adapter: Adapter } | { verb: "worker-hooks" | "home-hooks"; adapter: Adapter; dir: string };

/** The request `args` make, or undefined when they don't make one. */
function parse(args: string[]): Request | undefined {
  const [verb, harness, dir] = args;
  const adapter = harness === undefined ? undefined : ADAPTERS[harness];
  if (!adapter) return undefined;
  if (verb === "install" && dir === undefined) return { verb, adapter };
  if ((verb === "worker-hooks" || verb === "home-hooks") && dir) return { verb, adapter, dir };
  return undefined;
}

export const adapterCommand: Command = {
  name: "adapter",
  usage: "adapter install|worker-hooks|home-hooks <harness> [dir]",
  summary: "Wire the Home into a harness, or write the Rails into a Worker's folder or the Chief's Rail into the Home; safe to rerun",
  run(args) {
    const request = parse(args);
    if (!request) {
      console.error(`guild adapter: ${USAGE}`);
      return 1;
    }
    const log = new InstallLog();
    try {
      if (request.verb === "install") {
        /** HOME first, so tests (and the Master) choose which home folder is written. */
        request.adapter.install({ homeRoot: HOME_ROOT, userHome: process.env.HOME || homedir() }, log);
      } else if (request.verb === "worker-hooks") {
        request.adapter.workerHooks({ homeRoot: HOME_ROOT }, request.dir, log);
      } else {
        request.adapter.homeHooks({ homeRoot: HOME_ROOT }, request.dir, log);
      }
    } catch (err) {
      if (log.changes.length > 0) console.log(log.report());
      console.error(`guild adapter ${request.verb}: ${err instanceof Error ? err.message : String(err)}`);
      return 1;
    }
    console.log(log.report());
    return log.conflicts.length > 0 ? 1 : 0;
  },
};
