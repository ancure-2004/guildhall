/**
 * Harness-neutral Hook Codec seam (Spec 0007, ADR 0013): translates
 * harness-specific hook payloads on stdin into canonical `HookInput` and
 * encodes canonical `HookOutput` decisions back to the harness.
 */
import { ADAPTER_NAMES, type AdapterName } from "../config.ts";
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

/** Return the HookCodec for `harness`. */
export function codecFor(harness: HarnessName): HookCodec {
  if (harness === "opencode") return OPENCODE_CODEC;
  return AGY_CODEC;
}
