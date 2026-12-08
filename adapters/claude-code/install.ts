/**
 * `claude-code` Adapter installer (Spec 0007, ADR 0013):
 * - `installClaudeCode`: links Home skills into `~/.claude/skills/` via `adapters/claude-code/skills.ts` (never writes `~/.claude/agents/`).
 * - `writeClaudeCodeHomeHooks` / `writeClaudeCodeWorkerHooks`: writes git-hidden `.claude/settings.local.json`.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { InstallContext, WorkerHooksContext } from "../shared/install-types.ts";
import { InstallLog } from "../install-log.ts";
import { linkClaudeCodeSkills } from "../shared/claude-code-skills.ts";

type HookEntry = Record<string, unknown>;
type HooksMap = Record<string, HookEntry[]>;

function readExistingSettings(file: string): Record<string, unknown> {
  if (!existsSync(file)) return {};
  const raw = readFileSync(file, "utf8");
  if (raw.trim() === "") return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid JSON in ${file}: ${msg}`, { cause: err });
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Invalid settings in ${file}: expected a JSON object`);
  }
  return parsed as Record<string, unknown>;
}

function mergeHooks(existingHooks: unknown, guildHooks: HooksMap): HooksMap {
  const base: Record<string, unknown> =
    existingHooks !== null && typeof existingHooks === "object" && !Array.isArray(existingHooks)
      ? { ...(existingHooks as Record<string, unknown>) }
      : {};
  for (const [event, entries] of Object.entries(guildHooks)) {
    const prev = Array.isArray(base[event]) ? [...(base[event] as HookEntry[])] : [];
    const seen = new Set(prev.map((e) => JSON.stringify(e)));
    for (const entry of entries) {
      const key = JSON.stringify(entry);
      if (!seen.has(key)) {
        prev.push(entry);
        seen.add(key);
      }
    }
    base[event] = prev;
  }
  return base as HooksMap;
}

function writeSettings(dir: string, hooks: HooksMap, log: InstallLog): void {
  const file = join(dir, ".claude", "settings.local.json");
  const data = readExistingSettings(file);
  const next: Record<string, unknown> = {
    ...data,
    hooks: mergeHooks(data.hooks, hooks),
  };
  const content = JSON.stringify(next, null, 2) + "\n";
  log.writeFile(file, content);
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
