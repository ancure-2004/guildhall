/**
 * `guild home-rail <harness>`: the Chief's Backlog Rail (ticket 07). Reads one
 * PreToolUse hook call on stdin and denies only what reaches the Home's Backlog,
 * which only `guild` may touch; everything else gets no opinion, so the Master's
 * normal permission prompts stay. Worker Rails are `guild hook`, not this.
 */
import { isAbsolute, join, relative, resolve } from "node:path";
import type { Command } from "../cli.ts";
import { HOME_ROOT } from "../home-root.ts";

const REASON =
  "the Backlog is the Home's memory and only guild may touch it: add a Request with `guild request add`, see the day with `guild today`";

/**
 * A path to the Backlog folder or file, or running tasks-axi as a command; the bare
 * word "backlog" and a mention of tasks-axi are fine (`grep -n tasks-axi FACTS.md`).
 */
const BACKLOG_COMMAND = /(^|[\s'"=:/~])backlog(\/|\.md\b)|(^|[;&|(`]\s*)tasks-axi\b/;

/** One tool call, as the Rail needs it. */
type Call = { files: string[]; command?: string; cwd: string };

/** Whether `file` (absolute, or relative to `cwd`) is under the Home's backlog/. */
function inBacklog(file: string, cwd: string): boolean {
  const rel = relative(join(HOME_ROOT, "backlog"), resolve(cwd, file));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function judge(call: Call): string | undefined {
  if (call.command !== undefined && BACKLOG_COMMAND.test(call.command)) return REASON;
  return call.files.some((f) => inBacklog(f, call.cwd)) ? REASON : undefined;
}

/** Claude Code's PreToolUse payload: `tool_input.file_path` (or `notebook_path`) for edits, `tool_input.command` for Bash. */
function readClaudeCode(stdin: string): Call {
  const p = JSON.parse(stdin) as { cwd?: unknown; tool_input?: Record<string, unknown> };
  const input = p.tool_input ?? {};
  const files = [input.file_path, input.notebook_path].filter((f): f is string => typeof f === "string");
  const command = typeof input.command === "string" ? input.command : undefined;
  return { files, command, cwd: typeof p.cwd === "string" ? p.cwd : HOME_ROOT };
}

/** Claude Code reads empty stdout as no opinion, and this shape as a deny whose reason reaches the model. */
function answerClaudeCode(reason: string | undefined): string {
  if (reason === undefined) return "";
  return JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }) + "\n";
}

const HARNESSES: Record<string, { read(stdin: string): Call; answer(reason: string | undefined): string }> = {
  "claude-code": { read: readClaudeCode, answer: answerClaudeCode },
};

async function readStdin(): Promise<string> {
  let data = "";
  for await (const chunk of process.stdin) data += chunk;
  return data;
}

const homeRail: Command = {
  name: "home-rail",
  usage: "home-rail <harness>",
  summary: `Keep the Chief out of the Backlog: a PreToolUse hook (${Object.keys(HARNESSES).join(", ")})`,
  async run(args) {
    const harness = HARNESSES[args[0] ?? ""];
    if (!harness) {
      console.error(`guild home-rail: unknown harness: ${args[0] ?? "(none)"}. Known: ${Object.keys(HARNESSES).join(", ")}`);
      return 1;
    }
    /** Fail open: a broken guard must not lock the Master out of the Home. */
    try {
      process.stdout.write(harness.answer(judge(harness.read(await readStdin()))));
    } catch (err) {
      console.error(`guild home-rail: could not read the hook input, so nothing was checked: ${err instanceof Error ? err.message : String(err)}`);
    }
    return 0;
  },
};

export default homeRail;
