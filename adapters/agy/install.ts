/**
 * agy Adapter (tickets 10, 14). Everything agy-specific lives here.
 * - installAgy: the Role agents in the global plugin, and the skills.
 * - writeAgyWorkerHooks: the Rails, as workspace hooks in one Worker's folder.
 *
 * Formats, from agy's built-in docs (~/.gemini/antigravity-cli/builtin/skills/):
 * - Plugin: `~/.gemini/config/plugins/<dir>/plugin.json` marks the folder; a
 *   hand-placed plugin is discovered and enabled by default
 *   (agy-customizations/docs/plugins.md, plugin/SKILL.md "Step 3").
 * - Hooks: `hooks.json` (workspace: `<folder>/.agents/hooks.json`), top-level
 *   key = hook name; PreToolUse and PostToolUse take `[{matcher, hooks: [handler]}]`,
 *   PostInvocation and Stop take `[handler]`; commands run via `sh -c` in the folder holding
 *   hooks.json (agy-customizations/docs/hooks.md).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { InstallLog } from "../install-log.ts";
import { checkoutRoot, hideFromGit } from "../git-hide.ts";
import { linkClaudeCodeSkills } from "../claude-code/skills.ts";
import { AGY_TOOLS } from "../../guild/src/hook/tool-call.ts";
import { isReadOnly } from "../../guild/src/roles.ts";
import { asObject, readJson } from "../../guild/src/json.ts";

/** The hook name guild owns inside hooks.json; other names are left alone. */
const HOOK_NAME = "guild";
const PLUGIN_DIR_NAME = "guildhall";

export type InstallContext = {
  /** The Home repo root. */
  homeRoot: string;
  /** The user's home folder, from HOME. */
  userHome: string;
};

/** What writing one Worker's hooks needs: only the Home, never the user's home folder. */
export type WorkerHooksContext = Pick<InstallContext, "homeRoot">;

function shellQuote(s: string): string {
  return `'${s.replaceAll("'", `'\\''`)}'`;
}

/** The command agy runs for one Rail: absolute node + absolute guild bin. */
function guildHookCommand(ctx: WorkerHooksContext, event: string): string {
  const bin = join(ctx.homeRoot, "guild/bin/guild.ts");
  return `${shellQuote(process.execPath)} ${shellQuote(bin)} hook ${event}`;
}

function rails(ctx: WorkerHooksContext) {
  const handler = (event: string, timeout: number) => ({ type: "command", command: guildHookCommand(ctx, event), timeout });
  return {
    /** Match every tool: guild decides which calls write files (guild/src/hook/tool-call.ts). */
    PreToolUse: [{ matcher: "*", hooks: [handler("pre-tool-use", 10)] }],
    /** The Project's lint runs with a 20 s timeout inside guild. */
    PostToolUse: [{ matcher: "*", hooks: [handler("post-tool-use", 30)] }],
    /** Hands the saved lint findings to the model; agy drops them from PostToolUse (ticket 15). */
    PostInvocation: [handler("post-invocation", 10)],
    Stop: [handler("stop", 30)],
  };
}

/** agy's workspace hooks file, relative to the Worker's folder (agy-customizations/docs/hooks.md). */
const WORKER_HOOKS_FILE = ".agents/hooks.json";

/**
 * Write the Rails into one Worker's folder (its worktree) as agy workspace
 * hooks: `<worker>/.agents/hooks.json`, merged with any hooks the Project
 * already has there (only the `guild` entry is guild's), and hidden from git so
 * it is never in a diff or a commit. agy runs these hooks with the folder
 * holding hooks.json as working dir; guild takes the Project from
 * GUILD_PROJECT_DIR, set at launch, not from that folder or agy's `cwd`.
 */
export function writeAgyWorkerHooks(ctx: WorkerHooksContext, workerDir: string, log: InstallLog): void {
  const root = checkoutRoot(workerDir);
  /** Hide first, so a failure between the two never leaves a visible file. */
  hideFromGit(root, WORKER_HOOKS_FILE, log);
  log.mergeJson(join(root, WORKER_HOOKS_FILE), (hooks) => {
    hooks[HOOK_NAME] = rails(ctx);
  });
}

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
  const readOnly = isReadOnly(role);
  const tools = AGY_TOOLS.all.filter((t) => !(readOnly && AGY_TOOLS.fileWrite.has(t)));
  return [
    "---",
    `name: ${role}`,
    /** A JSON string is a valid YAML double-quoted scalar. */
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
    /** agy's strict validation wants a version; follow the Home's package version. */
    const version = asObject(readJson(join(ctx.homeRoot, "package.json")))?.version;
    if (typeof version === "string") manifest.version = version;
    /** Always overwritten, so a reinstall replaces an earlier install's text. */
    manifest.description = "Guildhall: one agent per Role, installed by `guild adapter install agy`.";
  });
  /**
   * No hooks here: the Rails go only into Worker folders (writeAgyWorkerHooks), so
   * the Master's and the Chief's agy sessions never meet them. Remove the entry
   * an earlier install wrote; other hooks in the plugin stay.
   */
  const pluginHooks = join(pluginDir, "hooks.json");
  if (existsSync(pluginHooks)) log.mergeJson(pluginHooks, (hooks) => void delete hooks[HOOK_NAME]);
  for (const role of roles(ctx)) log.writeFile(join(pluginDir, "agents", `${role}.md`), agentFile(ctx, role));

  /**
   * Skills: one entry in the global skills.json pointing at the Home's
   * skills/, scanned one level deep (agy-customizations/docs/json_configs.md).
   * Documented, unlike symlinked skill folders, and the Master's own entries stay.
   */
  const skillsDir = join(ctx.homeRoot, "skills");
  log.mergeJson(join(ctx.userHome, ".gemini/config/skills.json"), (config) => {
    const entries: unknown[] = Array.isArray(config.entries) ? config.entries : [];
    if (!entries.some((e) => asObject(e)?.path === skillsDir)) entries.push({ path: skillsDir });
    config.entries = entries;
  });
  /** The Master also works in Claude Code, so the same skills are linked there. */
  linkClaudeCodeSkills(ctx.homeRoot, ctx.userHome, log);
}
