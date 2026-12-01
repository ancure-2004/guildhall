/**
 * agy Adapter (tickets 10, 14). Everything agy-specific lives here.
 * - installAgy: the Role agents in the global plugin, and the skills.
 * - writeAgyWorkerHooks: the Rails, as workspace hooks in one Worker's folder.
 * - writeAgyHomeHooks: the Chief's Backlog Rail, as workspace hooks in the Home (ticket 07).
 *
 * agy's file formats (hooks, plugins, agents, skills) are in adapters/agy/FACTS.md.
 * - Plugin: `~/.gemini/config/plugins/<dir>/plugin.json` marks the folder
 *   (agy-customizations/docs/plugins.md, plugin/SKILL.md "Step 3").
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { InstallLog } from "../install-log.ts";
import { checkoutRoot, hideFromGit } from "../git-hide.ts";
import { linkClaudeCodeSkills } from "../claude-code/skills.ts";
import { AGY_TOOLS } from "../../guild/src/hook/tool-call.ts";
import { isReadOnly } from "../../guild/src/roles.ts";
import { asObject, readJson } from "../../guild/src/json.ts";
import { reachableWithoutLinks } from "../../guild/src/regular-file.ts";

/** The hook name guild owns inside hooks.json; other names are left alone. */
const HOOK_NAME = "guild";
const PLUGIN_DIR_NAME = "guildhall";

/** The agy plugin folder `guild adapter install agy` writes under a user's home folder. */
export function agyPluginDir(userHome: string): string {
  return join(userHome, ".gemini/config/plugins", PLUGIN_DIR_NAME);
}

export type InstallContext = {
  /** The Home repo root. */
  homeRoot: string;
  /** The user's home folder, from HOME. */
  userHome: string;
};

/**
 * What the Rails need: the Home; for a Worker folder given by hand, the Project's real git folder (`gitDir`), which its `.git` is
 * checked against before git runs there; and `copy` for a Ticket's copy the Runner made, where no git runs at all (see writeAgyWorkerHooks).
 */
export type WorkerHooksContext = Pick<InstallContext, "homeRoot"> & { gitDir?: string; copy?: boolean };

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
    /** Hands the saved lint findings to the model (ticket 15); PostToolUse cannot (see adapters/agy/FACTS.md). */
    PostInvocation: [handler("post-invocation", 10)],
    Stop: [handler("stop", 30)],
  };
}

/** agy's workspace hooks file, relative to the Worker's folder (see adapters/agy/FACTS.md). */
const WORKER_HOOKS_FILE = ".agents/hooks.json";

/**
 * Write the Rails into one Worker's folder (its copy of the Project) as agy workspace
 * hooks: `<worker>/.agents/hooks.json`, merged with any hooks the Project
 * already has there (only the `guild` entry is guild's), and hidden from git so
 * it is never in a diff or a commit. agy runs these hooks with the folder
 * holding hooks.json as working dir (see adapters/agy/FACTS.md); guild takes the Project from
 * GUILD_PROJECT_DIR, set at launch, not from that folder or agy's `cwd`.
 * For a Ticket's copy made by the Runner (`ctx.copy`) this runs before every Attempt, when the copy's git may have been
 * rewritten by boxed code, so it runs no git: it writes the file, never through a link (hideWorkerHooks hid it once, when the copy was made).
 */
export function writeAgyWorkerHooks(ctx: WorkerHooksContext, workerDir: string, log: InstallLog): void {
  if (ctx.copy === true) {
    if (!reachableWithoutLinks(workerDir, WORKER_HOOKS_FILE, false)) throw new Error(`${join(workerDir, WORKER_HOOKS_FILE)} is a link or not a regular file, so the Rails are not written there`);
    log.mergeJson(join(workerDir, WORKER_HOOKS_FILE), (hooks) => {
      hooks[HOOK_NAME] = rails(ctx);
    });
    return;
  }
  const root = checkoutRoot(workerDir, ctx.gitDir);
  /** Hide first, so a failure between the two never leaves a visible file. */
  hideFromGit(root, WORKER_HOOKS_FILE, log, ctx.gitDir);
  log.mergeJson(join(root, WORKER_HOOKS_FILE), (hooks) => {
    hooks[HOOK_NAME] = rails(ctx);
  });
}

/**
 * Hide the Rails file from git in a Ticket's copy the Runner has just made (once; git runs there only now, before any boxed code
 * has touched the copy): `gitDir` is the copy's own git folder, which its `.git` is checked against.
 */
export function hideWorkerHooks(copy: string, gitDir: string, log: InstallLog): void {
  hideFromGit(checkoutRoot(copy, gitDir), WORKER_HOOKS_FILE, log, gitDir);
}

/** The hook name of the Chief's Backlog Rail inside the Home's hooks.json. */
const HOME_HOOK_NAME = "guild-home";

/** Only tools that write files or run a shell: read tools never meet the Rail, so they keep agy's normal flow. */
const CHIEF_RAIL_TOOLS = `^(${[...AGY_TOOLS.fileWrite, ...AGY_TOOLS.shell].join("|")})$`;

/**
 * Write the Chief's Backlog Rail into the Home as agy workspace hooks:
 * `<home>/.agents/hooks.json`, merged with what is there and hidden from git.
 * agy loads it in every session whose first workspace is the Home, which is
 * every plain `agy` when the Home is agy's default project (see adapters/agy/FACTS.md).
 */
export function writeAgyHomeHooks(ctx: WorkerHooksContext, homeDir: string, log: InstallLog): void {
  const root = checkoutRoot(homeDir);
  hideFromGit(root, WORKER_HOOKS_FILE, log);
  const bin = join(ctx.homeRoot, "guild/bin/guild.ts");
  const handler = { type: "command", command: `${shellQuote(process.execPath)} ${shellQuote(bin)} home-rail agy`, timeout: 10 };
  log.mergeJson(join(root, WORKER_HOOKS_FILE), (hooks) => {
    hooks[HOME_HOOK_NAME] = { PreToolUse: [{ matcher: CHIEF_RAIL_TOOLS, hooks: [handler] }] };
  });
}

/** The Roles: every `roles/<role>/<role>.md` that has its allowed-files `roles/<role>/<role>.json`. */
function roles(ctx: InstallContext): string[] {
  const dir = join(ctx.homeRoot, "roles");
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(dir, e.name, `${e.name}.md`)) && existsSync(join(dir, e.name, `${e.name}.json`)))
    .map((e) => e.name)
    .sort();
}

/** First paragraph after the title, on one line: "You are a Builder: ...". */
function describe(instructions: string): string {
  const paragraph = instructions.split(/\n\s*\n/).find((p) => p.trim() && !p.trim().startsWith("#"));
  return (paragraph ?? "").replace(/\s+/g, " ").trim();
}

/**
 * One agy agent per Role, launched as `agy --agent <role>`. Format: see
 * adapters/agy/FACTS.md (Agents, plugins, skills). The body is the Role file
 * itself, so the Role stays the one copy.
 */
function agentFile(ctx: InstallContext, role: string): string {
  const instructions = readFileSync(join(ctx.homeRoot, "roles", role, `${role}.md`), "utf8");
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
  const pluginDir = agyPluginDir(ctx.userHome);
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
   * skills/, which agy scans one level deep (see adapters/agy/FACTS.md).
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
