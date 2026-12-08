/**
 * `opencode` Adapter installer (Spec 0007, ADR 0013):
 * - `installOpencode`: symlinks Home skills into `~/.config/opencode/skills/`.
 * - `writeOpencodeHomeHooks` / `writeOpencodeWorkerHooks`: writes `.opencode/plugin/guildhall.ts` and `.opencode/opencode.json`.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { InstallContext, WorkerHooksContext } from "../shared/install-types.ts";
import { InstallLog } from "../install-log.ts";

const PLUGIN_BRIDGE = (preCmd: string, postCmd?: string): string => `import { execFileSync } from "node:child_process";

export default async function guildhallPlugin() {
  return {
    "tool.execute.before": async (input: unknown) => {
      const out = execFileSync("sh", ["-c", ${JSON.stringify(preCmd)}], { input: JSON.stringify(input), encoding: "utf8" });
      const parsed = JSON.parse(out || "{}") as { decision?: string; reason?: string };
      if (parsed.decision === "deny") throw new Error(parsed.reason || "Blocked by Guildhall Rail");
    },${
      postCmd
        ? `
    "tool.execute.after": async (input: unknown) => {
      execFileSync("sh", ["-c", ${JSON.stringify(postCmd)}], { input: JSON.stringify(input), encoding: "utf8" });
    },`
        : ""
    }
  };
}
`;

function buildAgentsConfig(homeRoot: string): Record<string, { prompt: string }> {
  const rolesDir = join(homeRoot, "roles");
  const agents: Record<string, { prompt: string }> = {};
  if (!existsSync(rolesDir)) return agents;
  for (const entry of readdirSync(rolesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const promptFile = join(rolesDir, entry.name, `${entry.name}.md`);
    if (existsSync(promptFile)) {
      agents[entry.name] = { prompt: readFileSync(promptFile, "utf8") };
    }
  }
  return agents;
}

/** Symlink Home skills into `~/.config/opencode/skills/`. */
export function installOpencode(ctx: InstallContext, log: InstallLog): void {
  const skillsDir = join(ctx.homeRoot, "skills");
  if (!existsSync(skillsDir)) return;
  const targetRoot = join(ctx.userHome, ".config", "opencode", "skills");
  for (const entry of readdirSync(skillsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    log.link(join(targetRoot, entry.name), join(skillsDir, entry.name));
  }
}

/** Write the Chief's Backlog Rail into `.opencode/plugin/guildhall.ts` in `homeDir`. */
export function writeOpencodeHomeHooks(_ctx: WorkerHooksContext, homeDir: string, log: InstallLog): void {
  log.writeFile(join(homeDir, ".opencode", "plugin", "guildhall.ts"), PLUGIN_BRIDGE("guild home-rail --harness opencode"));
}

/** Write Worker Rails and Role config into `.opencode/` in `workerDir`. */
export function writeOpencodeWorkerHooks(ctx: WorkerHooksContext, workerDir: string, log: InstallLog): void {
  log.writeFile(
    join(workerDir, ".opencode", "plugin", "guildhall.ts"),
    PLUGIN_BRIDGE("guild hook pre-tool-use --harness opencode", "guild hook post-tool-use --harness opencode"),
  );
  log.writeFile(
    join(workerDir, ".opencode", "opencode.json"),
    JSON.stringify({ agent: buildAgentsConfig(ctx.homeRoot) }, null, 2) + "\n",
  );
}
