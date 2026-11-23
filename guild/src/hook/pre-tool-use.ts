// PreToolUse Rail: allow or deny a file write by the current Role's allowed files,
// and deny any shell command that reaches for the Backlog.
// Answers agy's PreToolUse contract: {"decision":"allow"|"deny","reason":...}.
// Tools that write no file get `{}` (no opinion), so guild never auto-approves them.
import { judgeWrite } from "./allowed-files.ts";
import type { HookInput } from "./input.ts";
import type { HookOutput } from "./index.ts";
import { shellCommand, writeTargets } from "./tool-call.ts";

/**
 * A heuristic, not a sandbox: a command naming the Backlog folder (`backlog/`,
 * or `backlog` as a whole argument) or running tasks-axi. A command that
 * builds the path some other way still gets through.
 */
const BACKLOG_COMMAND = /(^|[\s'"=:/])backlog(\/|[\s'";]|$)|\btasks-axi\b/;

export function preToolUse(input: HookInput): HookOutput {
  if (!input.toolCall) return {};
  const command = shellCommand(input.toolCall);
  if (command !== undefined) {
    if (BACKLOG_COMMAND.test(command)) {
      return { decision: "deny", reason: "the Backlog holds your Ticket; only guild may read or change it, not a shell command" };
    }
    return {};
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
