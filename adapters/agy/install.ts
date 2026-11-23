// agy Adapter install (ticket 10). Everything agy-specific lives here.
//
// Formats, from agy's built-in docs (~/.gemini/antigravity-cli/builtin/skills/):
// - Plugin: `~/.gemini/config/plugins/<dir>/plugin.json` marks the folder; a
//   hand-placed plugin is discovered and enabled by default
//   (agy-customizations/docs/plugins.md, plugin/SKILL.md "Step 3").
// - Hooks: `<plugin>/hooks.json`, top-level key = hook name; PreToolUse and
//   PostToolUse take `[{matcher, hooks: [handler]}]`, Stop takes `[handler]`;
//   commands run via `sh -c` in the folder holding hooks.json
//   (agy-customizations/docs/hooks.md).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { InstallLog } from "../install-log.ts";
import { linkClaudeCodeSkills } from "../claude-code/skills.ts";

/** The hook name guild owns inside hooks.json; other names are left alone. */
const HOOK_NAME = "guild";
const PLUGIN_DIR_NAME = "guildhall";

export type InstallContext = {
  /** The Home repo root. */
  homeRoot: string;
  /** The user's home folder, from HOME. */
  userHome: string;
};

function shellQuote(s: string): string {
  return `'${s.replaceAll("'", `'\\''`)}'`;
}

/** The command agy runs for one Rail: absolute node + absolute guild bin. */
function guildHookCommand(ctx: InstallContext, event: string): string {
  const bin = join(ctx.homeRoot, "guild/bin/guild.ts");
  return `${shellQuote(process.execPath)} ${shellQuote(bin)} hook ${event}`;
}

function rails(ctx: InstallContext) {
  const handler = (event: string, timeout: number) => ({ type: "command", command: guildHookCommand(ctx, event), timeout });
  return {
    // Match every tool: guild decides which calls write files (guild/src/hook/tool-call.ts).
    PreToolUse: [{ matcher: "*", hooks: [handler("pre-tool-use", 10)] }],
    // The Project's lint runs with a 20 s timeout inside guild.
    PostToolUse: [{ matcher: "*", hooks: [handler("post-tool-use", 30)] }],
    Stop: [handler("stop", 30)],
  };
}

/**
 * Tool grants for an agent. An agent without `tools` gets only a small
 * read-only default, and "all tools" is written as this list
 * (migrate-agent-settings/SKILL.md, "agents/<name>.md").
 */
const ALL_TOOLS = ["read_file", "edit_file", "write_file", "run_command", "manage_task", "search_web"];
const FILE_WRITE_TOOLS = new Set(["edit_file", "write_file"]);

/** The Roles: every `roles/<role>.md` that has its allowed-files `roles/<role>.json`. */
function roles(ctx: InstallContext): string[] {
  const dir = join(ctx.homeRoot, "roles");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md") && existsSync(join(dir, f.replace(/\.md$/, ".json"))))
    .map((f) => f.replace(/\.md$/, ""))
    .sort();
}

/** First paragraph after the title, on one line: "You are a Builder: ...". */
function describe(instructions: string): string {
  const paragraph = instructions.split(/\n\s*\n/).find((p) => p.trim() && !p.trim().startsWith("#"));
  return (paragraph ?? "").replace(/\s+/g, " ").trim();
}

/**
 * One agy agent per Role, launched as `agy --agent <role>`. Format: YAML
 * frontmatter then the system prompt (plugin/SKILL.md "agents/<agent>.md",
 * and the plugin agent shipped in ~/.gemini/config/plugins/firebase/agents/).
 * The body is the Role file itself, so the Role stays the one copy.
 */
function agentFile(ctx: InstallContext, role: string): string {
  const instructions = readFileSync(join(ctx.homeRoot, "roles", `${role}.md`), "utf8");
  const allowed = JSON.parse(readFileSync(join(ctx.homeRoot, "roles", `${role}.json`), "utf8"));
  const readOnly = Array.isArray(allowed.allow) && allowed.allow.length === 0;
  const tools = ALL_TOOLS.filter((t) => !(readOnly && FILE_WRITE_TOOLS.has(t)));
  return [
    "---",
    `name: ${role}`,
    // A JSON string is a valid YAML double-quoted scalar.
    `description: ${JSON.stringify(describe(instructions))}`,
    `tools: [${tools.join(", ")}]`,
    "mainAgent: true",
    "subagent: false",
    "---",
    instructions,
  ].join("\n");
}

export function installAgy(ctx: InstallContext, log: InstallLog): void {
  const pluginDir = join(ctx.userHome, ".gemini/config/plugins", PLUGIN_DIR_NAME);
  log.mergeJson(join(pluginDir, "plugin.json"), (manifest) => {
    manifest.name ??= PLUGIN_DIR_NAME;
    manifest.description ??= "Guildhall: Rails as hooks and one agent per Role, installed by `guild adapter install agy`.";
  });
  log.mergeJson(join(pluginDir, "hooks.json"), (hooks) => {
    hooks[HOOK_NAME] = rails(ctx);
  });
  for (const role of roles(ctx)) log.writeFile(join(pluginDir, "agents", `${role}.md`), agentFile(ctx, role));

  // Skills: one entry in the global skills.json pointing at the Home's
  // skills/, scanned one level deep (agy-customizations/docs/json_configs.md).
  // Documented, unlike symlinked skill folders, and the Master's own entries stay.
  const skillsDir = join(ctx.homeRoot, "skills");
  log.mergeJson(join(ctx.userHome, ".gemini/config/skills.json"), (config) => {
    if (!Array.isArray(config.entries)) config.entries = [];
    if (!config.entries.some((e: { path?: string }) => e?.path === skillsDir)) config.entries.push({ path: skillsDir });
  });
  // The Master also works in Claude Code, so the same skills are linked there.
  linkClaudeCodeSkills(ctx.homeRoot, ctx.userHome, log);
}
