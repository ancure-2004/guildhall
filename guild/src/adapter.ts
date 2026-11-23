// `guild adapter install <harness>`: wire the Home into one harness. The
// harness-specific code lives in the Home's `adapters/<harness>/`.
import { homedir } from "node:os";
import { join } from "node:path";
import type { Command } from "./cli.ts";
import { InstallLog } from "../../adapters/install-log.ts";
import { installAgy, type InstallContext } from "../../adapters/agy/install.ts";

const HOME_ROOT = join(import.meta.dirname, "../..");

const ADAPTERS: Record<string, (ctx: InstallContext, log: InstallLog) => void> = {
  agy: installAgy,
};

export const adapterCommand: Command = {
  name: "adapter",
  usage: "adapter install <harness>",
  summary: `Wire the Home into a harness (${Object.keys(ADAPTERS).join(", ")}); safe to rerun`,
  run(args) {
    const [verb, harness] = args;
    const install = harness === undefined ? undefined : ADAPTERS[harness];
    if (verb !== "install" || !install) {
      console.error(`guild adapter: usage: guild adapter install <${Object.keys(ADAPTERS).join("|")}>`);
      return 1;
    }
    // HOME first, so tests (and the Master) choose which home folder is written.
    const userHome = process.env.HOME || homedir();
    const log = new InstallLog();
    install({ homeRoot: HOME_ROOT, userHome }, log);
    console.log(log.report());
    return log.conflicts.length > 0 ? 1 : 0;
  },
};
