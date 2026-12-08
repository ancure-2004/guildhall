/**
 * PreToolUse Rail: allow or deny a file write by the current Role's allowed files,
 * and deny any shell command that reaches for the Backlog or the Rails.
 * Answers agy's PreToolUse contract: {"decision":"allow"|"deny","reason":...}.
 * Every answer carries a decision: agy reads one without it as deny (ticket 12).
 * `allow` approves without asking, which headless Workers need anyway. Each call is also one
 * turn of the Worker's budget, and past turns.stop every call is denied (turn-budget.ts).
 */
import { judgeWrite } from "./allowed-files.ts";
import type { HookInput } from "./input.ts";
import type { HookOutput } from "./index.ts";
import { budgetDir, spentReason } from "../config/turn-budget.ts";
import { parseServers, SERVERS_ENV, startsServer } from "./servers.ts";
import { errorMessage } from "../config/errors.ts";
import { shellCommand, writeTargets } from "./tool-call.ts";

/** `name` as a whole path component or argument: `x/name/y`, `~/name`, `"name"`, `name;`. */
const component = (name: string) => new RegExp(`(^|[\\s'"=:/~}])${name.replace(/\./g, "\\.")}(/|[\\s'";&|)]|$)`);

/**
 * The shell commands every Role is denied. The one place for this heuristic:
 * it is not a sandbox. A command that builds the path some other way
 * (variables, `find`, globs, a script) still gets through; the Gate's diff
 * check is what catches files changed that way. It can't see a change to
 * agy's config, which is outside the Project, so these denies are all that
 * keeps a shell command off the Rails.
 */
const DENIED_COMMANDS: Array<{ pattern: RegExp; reason: string }> = [
  {
    /** The Backlog folder (`backlog/`, or `backlog` as a whole argument), or tasks-axi. */
    pattern: new RegExp(`${component("backlog").source}|\\btasks-axi\\b`),
    reason: "the Backlog holds your Ticket; only guild may read or change it, not a shell command",
  },
  {
    /**
     * agy's config folder (`~/.gemini`, `$HOME/.gemini`, any `.gemini` folder:
     * plugins incl. the Home's `guildhall` plugin, agents), the Worker hooks
     * file `.agents/hooks.json` (or the whole `.agents` folder as one argument,
     * which would take the Worker hooks file with it), and `agy plugin(s) ...`.
     * Paths under `.agents/` such as `.agents/skills/` are left alone.
     */
    pattern: new RegExp(
      `${component(".gemini").source}|${component(".agents/hooks.json").source}|${component(".claude/settings.local.json").source}|${component(".opencode").source}|(^|[\\s'"=:/~}])\\.agents/?([\\s'";&|)]|$)|\\bagy\\s+plugins?\\b`,
    ),
    reason: "the Worker hooks files (.agents/hooks.json, .claude/settings.local.json, .opencode/) and agy's config (~/.gemini) hold the Rails on your work; no Worker may touch them",
  },
];

/**
 * The Worker's turn counter (turns.log, turn-stop, turn-warned in its GUILD_STATE) is guild's: a shell command that
 * names those files, or the GUILD_STATE folder itself, could truncate the count and get past the turn budget (ADR 0008).
 */
const TURN_COUNTER = /\b(turns\.log|turn-stop|turn-warned)\b/;

/** The one-line reason a shell command that names the turn counter or GUILD_STATE is denied. */
const TURN_REASON = "the Worker's turn counter (turns.log, turn-stop, turn-warned) and its GUILD_STATE folder are guild's; no shell command may touch them";

/** The shell commands denied because they name the Worker's GUILD_STATE folder, when it is set. */
function stateFolderRules(): Array<{ pattern: RegExp; reason: string }> {
  const state = process.env.GUILD_STATE;
  if (state === undefined || state === "") return [];
  return [{ pattern: new RegExp(state.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), reason: TURN_REASON }];
}

/** The one-line reason a shell command that starts a Project's server is denied with, for every Role (day-4 ticket 07). */
const SERVER_REASON = "the Verifier starts the app; run the tests instead";

/**
 * The server-list rule (servers.ts): the list is GUILD_SERVERS, which the Runner read at the Ticket's base commit;
 * the Ticket's copy's checks/servers.json is never opened, so a Worker cannot change the answer. A command that starts
 * one of the servers is denied. No GUILD_SERVERS means no list; a GUILD_SERVERS that is not valid denies every
 * shell command (fail closed). Undefined = no denial.
 */
function denyServerStart(command: string): HookOutput | undefined {
  const value = process.env[SERVERS_ENV];
  if (value === undefined || value === "") return undefined;
  let servers;
  try {
    servers = parseServers(value);
  } catch (err) {
    return { decision: "deny", reason: oneLine(errorMessage(err)) };
  }
  return startsServer(command, servers) ? { decision: "deny", reason: SERVER_REASON } : undefined;
}

const ALLOW: HookOutput = { decision: "allow" };

/** The one-line reason every shell command is denied to the Reviewer Role (day-4 ticket 09): it reads files and runs nothing. */
const REVIEWER_REASON = "the Reviewer only reads; it never runs code from the Ticket's copy";

/**
 * Every call is a turn, denied ones too; past turns.stop every tool is denied (turn-budget.ts).
 * Runs before the Role's checks, so a spent budget stops every tool, shell commands included.
 */
export function preToolUse(input: HookInput): HookOutput {
  const dir = budgetDir();
  const spent = dir === undefined ? undefined : spentReason(dir);
  if (spent !== undefined) return { decision: "deny", reason: spent };
  if (!input.toolCall) return ALLOW;
  const command = shellCommand(input.toolCall);
  if (command !== undefined) {
    const serverDeny = denyServerStart(command);
    if (serverDeny !== undefined) return serverDeny;
    const rules = [...DENIED_COMMANDS, { pattern: TURN_COUNTER, reason: TURN_REASON }, ...stateFolderRules()];
    const rule = rules.find((r) => r.pattern.test(command));
    if (rule) return { decision: "deny", reason: rule.reason };
    return input.role === "reviewer" ? { decision: "deny", reason: REVIEWER_REASON } : ALLOW;
  }
  const targets = writeTargets(input.toolCall);
  if (targets === "none") return ALLOW;
  if (targets.length === 0) {
    return { decision: "deny", reason: `guild could not find which file ${input.toolCall.name} writes, so it is blocked` };
  }
  for (const file of targets) {
    const v = judgeWrite(input.role, file, input.projectDir);
    if (!v.allowed) return { decision: "deny", reason: oneLine(v.reason) };
  }
  return ALLOW;
}

function oneLine(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}
