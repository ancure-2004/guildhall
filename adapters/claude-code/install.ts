/**
 * `claude-code` Adapter installer (Spec 0007, ADR 0013):
 * - `installClaudeCode`: links Home skills into `~/.claude/skills/` via `adapters/claude-code/skills.ts` (never writes `~/.claude/agents/`).
 * - `writeClaudeCodeHomeHooks` / `writeClaudeCodeWorkerHooks`: writes git-hidden `.claude/settings.local.json`.
 */
import { join } from "node:path";
import type { InstallContext, WorkerHooksContext } from "../agy/install.ts";
import { InstallLog } from "../install-log.ts";
import { linkClaudeCodeSkills } from "./skills.ts";

function writeSettings(dir: string, hooks: Record<string, unknown>, log: InstallLog): void {
  const file = join(dir, ".claude", "settings.local.json");
  log.writeFile(file, JSON.stringify({ hooks }, null, 2) + "\n");
}

/** Install Home skills into `~/.claude/skills/` (no `~/.claude/agents/`). */
export function installClaudeCode(ctx: InstallContext, log: InstallLog): void {
  linkClaudeCodeSkills(ctx.homeRoot, ctx.userHome, log);
}

/** Write the Chief's Backlog Rail into `.claude/settings.local.json` in `homeDir`. */
export function writeClaudeCodeHomeHooks(_ctx: WorkerHooksContext, homeDir: string, log: InstallLog): void {
  writeSettings(homeDir, {
    PreToolUse: [
      {
        matcher: "Edit|Write|Bash",
        hooks: [{ type: "command", command: "guild home-rail --harness claude-code" }],
      },
    ],
  }, log);
}

/** Write Worker Rails into `.claude/settings.local.json` in `workerDir`. */
export function writeClaudeCodeWorkerHooks(_ctx: WorkerHooksContext, workerDir: string, log: InstallLog): void {
  writeSettings(workerDir, {
    PreToolUse: [{ matcher: ".*", hooks: [{ type: "command", command: "guild hook pre-tool-use --harness claude-code" }] }],
    PostToolUse: [{ matcher: ".*", hooks: [{ type: "command", command: "guild hook post-tool-use --harness claude-code" }] }],
    Stop: [{ matcher: ".*", hooks: [{ type: "command", command: "guild hook stop --harness claude-code" }] }],
  }, log);
}
