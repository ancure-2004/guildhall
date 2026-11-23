// PreToolUse Rail: allow or deny a file write by the current Role's allowed files,
// and deny any shell command that reaches for the Backlog.
// Answers agy's PreToolUse contract: {"decision":"allow"|"deny","reason":...}.
// Tools that write no file get `{}` (no opinion), so guild never auto-approves them.
import { judgeWrite } from "./allowed-files.ts";
import type { HookInput } from "./input.ts";
import type { HookOutput } from "./index.ts";
import { shellCommand, writeTargets } from "./tool-call.ts";

/** `name` as a whole path component or argument: `x/name/y`, `~/name`, `"name"`, `name;`. */
const component = (name: string) => new RegExp(`(^|[\\s'"=:/~}])${name.replace(/\./g, "\\.")}(/|[\\s'";&|)]|$)`);

/**
 * The shell commands every Role is denied. The one place for this heuristic:
 * it is not a sandbox. A command that builds the path some other way
 * (variables, `find`, globs, a script) still gets through; the Gate's diff
 * check is what catches files changed that way. It can't see a change to
 * agy's config, which is outside the Project, so these denies are all that
 * guards the Rails from a shell command.
 */
const DENIED_COMMANDS: Array<{ pattern: RegExp; reason: string }> = [
  {
    // The Backlog folder (`backlog/`, or `backlog` as a whole argument), or tasks-axi.
    pattern: new RegExp(`${component("backlog").source}|\\btasks-axi\\b`),
    reason: "the Backlog holds your Ticket; only guild may read or change it, not a shell command",
  },
  {
    // agy's config folder (`~/.gemini`, `$HOME/.gemini`, any `.gemini` folder: hooks,
    // plugins incl. the Home's `guildhall` plugin, agents), a workspace `.agents/`
    // folder, and `agy plugin(s) ...` (which can disable the guildhall plugin).
    pattern: new RegExp(`${component(".gemini").source}|${component(".agents").source}|\\bagy\\s+plugins?\\b`),
    reason: "agy's hook, plugin and agent config hold the Rails that guard your work; no Worker may touch them",
  },
];

export function preToolUse(input: HookInput): HookOutput {
  if (!input.toolCall) return {};
  const command = shellCommand(input.toolCall);
  if (command !== undefined) {
    const rule = DENIED_COMMANDS.find((r) => r.pattern.test(command));
    return rule ? { decision: "deny", reason: rule.reason } : {};
  }
  const targets = writeTargets(input.toolCall);
  if (targets === "none") return {};
  if (targets.length === 0) {
    return { decision: "deny", reason: `guild could not find which file ${input.toolCall.name} writes, so it is blocked` };
  }
  for (const file of targets) {
    const v = judgeWrite(input.role, file, input.cwd);
    if (!v.allowed) return { decision: "deny", reason: oneLine(v.reason) };
  }
  return { decision: "allow" };
}

function oneLine(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}
