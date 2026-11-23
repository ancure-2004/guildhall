// PreToolUse Rail: allow or deny a file write by the current Role's allowed files.
// Answers agy's PreToolUse contract: {"decision":"allow"|"deny","reason":...}.
// Tools that write no file get `{}` (no opinion), so guild never auto-approves them.
import { judgeWrite } from "./allowed-files.ts";
import type { HookInput } from "./input.ts";
import type { HookOutput } from "./index.ts";
import { writeTargets } from "./tool-call.ts";

export function preToolUse(input: HookInput): HookOutput {
  if (!input.toolCall) return {};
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
