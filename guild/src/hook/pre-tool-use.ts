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
import { budgetDir, spentReason } from "../turn-budget.ts";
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
      `${component(".gemini").source}|${component(".agents/hooks.json").source}|(^|[\\s'"=:/~}])\\.agents/?([\\s'";&|)]|$)|\\bagy\\s+plugins?\\b`,
    ),
    reason: "the Worker hooks file .agents/hooks.json and agy's config (~/.gemini) hold the Rails on your work; no Worker may touch them",
  },
];

const ALLOW: HookOutput = { decision: "allow" };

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
    const rule = DENIED_COMMANDS.find((r) => r.pattern.test(command));
    return rule ? { decision: "deny", reason: rule.reason } : ALLOW;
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
