// `guild adapter install <harness>`: wire the Home into one harness.
// `guild adapter worker-hooks <harness> <dir>`: put the Rails into one Worker's
// folder (the Runner calls it for every Worker). The harness-specific code
// lives in the Home's `adapters/<harness>/`.
import { homedir } from "node:os";
import type { Command } from "./cli.ts";
import { InstallLog } from "../../adapters/install-log.ts";
import { installAgy, writeAgyWorkerHooks, type InstallContext } from "../../adapters/agy/install.ts";
import { HOME_ROOT } from "./home-root.ts";

type Adapter = {
  install(ctx: InstallContext, log: InstallLog): void;
  /** Throws when `workerDir` can't take the hooks (e.g. not a git checkout). */
  workerHooks(ctx: Pick<InstallContext, "homeRoot">, workerDir: string, log: InstallLog): void;
};

const ADAPTERS: Record<string, Adapter> = {
  agy: { install: installAgy, workerHooks: writeAgyWorkerHooks },
};

const harnesses = Object.keys(ADAPTERS).join("|");
const USAGE = `usage: guild adapter install <${harnesses}> | guild adapter worker-hooks <${harnesses}> <worker-dir>`;

export const adapterCommand: Command = {
  name: "adapter",
  usage: "adapter install|worker-hooks <harness> [dir]",
  summary: "Wire the Home into a harness, or write the Rails into one Worker's folder; safe to rerun",
  run(args) {
    const [verb, harness, dir] = args;
    const adapter = harness === undefined ? undefined : ADAPTERS[harness];
    const ok = adapter && ((verb === "install" && dir === undefined) || (verb === "worker-hooks" && dir));
    if (!adapter || !ok) {
      console.error(`guild adapter: ${USAGE}`);
      return 1;
    }
    const log = new InstallLog();
    try {
      if (verb === "install") {
        // HOME first, so tests (and the Master) choose which home folder is written.
        adapter.install({ homeRoot: HOME_ROOT, userHome: process.env.HOME || homedir() }, log);
      } else {
        adapter.workerHooks({ homeRoot: HOME_ROOT }, dir!, log);
      }
    } catch (err) {
      if (log.changes.length > 0) console.log(log.report());
      console.error(`guild adapter ${verb}: ${err instanceof Error ? err.message : String(err)}`);
      return 1;
    }
    console.log(log.report());
    return log.conflicts.length > 0 ? 1 : 0;
  },
};
