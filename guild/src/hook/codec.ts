/**
 * Harness-neutral Hook Codec seam (Spec 0007, ADR 0013): translates
 * harness-specific hook payloads on stdin into canonical `HookInput` and
 * encodes canonical `HookOutput` decisions back to the harness.
 */
import { ADAPTER_NAMES, type AdapterName } from "../config/config.ts";
import type { HookOutput } from "./index.ts";
import { readHookInput, type HookInput, type ToolCall } from "./input.ts";

export type HarnessName = AdapterName;

export type HookCodec = {
  decode(stdin: string): HookInput;
  encode(event: string, output: HookOutput): HookOutput;
};

/** Parse `--harness <agy|claude-code|opencode>` from hook CLI args, defaulting to `agy`. */
export function parseHarnessFlag(args: string[]): { harness: HarnessName } | { error: string } {
  let harness: HarnessName = "agy";
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--harness") {
      const val = args[++i];
      if (!val || !(ADAPTER_NAMES as readonly string[]).includes(val)) {
        return { error: `unknown --harness value: ${val ?? "(missing)"}. Expected ${ADAPTER_NAMES.join("|")}.` };
      }
      harness = val as HarnessName;
    } else {
      return { error: `unknown option: ${args[i]}` };
    }
  }
  return { harness };
}

const AGY_CODEC: HookCodec = {
  decode: readHookInput,
  encode: (_event, output) => output,
};

const OPENCODE_TOOL_MAP: Record<string, string> = {
  edit: "write_to_file",
  write: "write_to_file",
  read: "view_file",
  bash: "run_command",
};

function decodeOpencode(stdin: string): HookInput {
  const raw: unknown = JSON.parse(stdin);
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("hook input is not a JSON object");
  }
  const p = raw as Record<string, unknown>;
  let toolCall: ToolCall | undefined;
  if (typeof p.tool === "string") {
    const rawArgs = p.args && typeof p.args === "object" ? (p.args as Record<string, unknown>) : {};
    const args: Record<string, unknown> = { ...rawArgs };
    if (typeof rawArgs.filePath === "string") {
      if (args.AbsolutePath === undefined) args.AbsolutePath = rawArgs.filePath;
      if (args.TargetFile === undefined) args.TargetFile = rawArgs.filePath;
    }
    toolCall = {
      name: OPENCODE_TOOL_MAP[p.tool] ?? p.tool,
      args,
    };
  }
  return {
    role: process.env.GUILD_ROLE || undefined,
    projectDir: process.env.GUILD_PROJECT_DIR || undefined,
    conversationId: typeof p.sessionID === "string" ? p.sessionID : undefined,
    toolCall,
    raw: p,
  };
}

const OPENCODE_CODEC: HookCodec = {
  decode: decodeOpencode,
  encode: (_event, output) => output,
};

const CLAUDE_TOOL_MAP: Record<string, string> = {
  Edit: "write_to_file",
  Write: "write_to_file",
  MultiEdit: "write_to_file",
  Read: "view_file",
  Bash: "run_command",
};

function decodeClaudeCode(stdin: string): HookInput {
  const raw: unknown = JSON.parse(stdin);
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("hook input is not a JSON object");
  }
  const p = raw as Record<string, unknown>;
  let toolCall: ToolCall | undefined;
  if (typeof p.tool_name === "string") {
    const ti = p.tool_input && typeof p.tool_input === "object" ? (p.tool_input as Record<string, unknown>) : {};
    const args: Record<string, unknown> = { ...ti };
    if (typeof ti.file_path === "string") {
      if (args.AbsolutePath === undefined) args.AbsolutePath = ti.file_path;
      if (args.TargetFile === undefined) args.TargetFile = ti.file_path;
    }
    toolCall = {
      id: typeof p.tool_use_id === "string" ? p.tool_use_id : undefined,
      name: CLAUDE_TOOL_MAP[p.tool_name] ?? p.tool_name,
      args,
    };
  }
  return {
    role: process.env.GUILD_ROLE || undefined,
    projectDir: process.env.GUILD_PROJECT_DIR || undefined,
    conversationId: typeof p.session_id === "string" ? p.session_id : undefined,
    toolCall,
    raw: p,
  };
}

function encodeClaudeCode(event: string, output: HookOutput): HookOutput {
  if (event === "pre-tool-use") {
    const decision = output.decision === "deny" ? "deny" : "allow";
    const reason = typeof output.reason === "string" ? output.reason : undefined;
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: decision,
        ...(reason ? { permissionDecisionReason: reason } : {}),
      },
    };
  }
  if (event === "post-tool-use") {
    if (typeof output.additionalContext === "string") {
      return { hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: output.additionalContext } };
    }
    return {};
  }
  if (event === "stop") {
    if (output.decision === "continue") {
      return { decision: "block", reason: typeof output.reason === "string" ? output.reason : "" };
    }
    return {};
  }
  return {};
}

const CLAUDE_CODE_CODEC: HookCodec = {
  decode: decodeClaudeCode,
  encode: encodeClaudeCode,
};

/** Return the HookCodec for `harness`. */
export function codecFor(harness: HarnessName): HookCodec {
  if (harness === "opencode") return OPENCODE_CODEC;
  if (harness === "claude-code") return CLAUDE_CODE_CODEC;
  return AGY_CODEC;
}
