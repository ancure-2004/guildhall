/**
 * `guild hook <event>`: the one entry point every Rail runs through.
 * The Adapter registers `guild hook pre-tool-use` (ticket 07), `post-tool-use`
 * (ticket 08), `post-invocation` (ticket 15) and `stop` (ticket 09) as harness hooks. This file owns the
 * harness contract: read JSON on stdin, print exactly one JSON line on stdout,
 * exit 0. agy's exit codes are unconfirmed and a failing hook is assumed skipped
 * (fail-open; see adapters/agy/FACTS.md), so errors become a JSON answer, never a non-zero exit.
 */
import { appendFileSync } from "node:fs";
import type { Command } from "../cli.ts";
import { codecFor, parseHarnessFlag } from "./codec.ts";
import { type HookInput } from "./input.ts";
import { preToolUse } from "./pre-tool-use.ts";
import { postToolUse } from "./post-tool-use.ts";
import { postInvocation } from "./post-invocation.ts";
import { stop } from "./stop.ts";

/** What a handler answers; printed as-is. `{}` means "nothing to say" (never valid for PreToolUse; see adapters/agy/FACTS.md). */
export type HookOutput = Record<string, unknown>;

export type HookHandler = (input: HookInput) => HookOutput | Promise<HookOutput>;

/** Event name (as used in `guild hook <event>`) -> handler. Tickets 08/09 add theirs here. */
const HANDLERS: Record<string, HookHandler> = {
  "pre-tool-use": preToolUse,
  "post-tool-use": postToolUse,
  "post-invocation": postInvocation,
  stop,
};

/** Answer when the hook input can't be used at all, per event. */
const FAIL_CLOSED: Record<string, HookOutput> = {
  "pre-tool-use": { decision: "deny", reason: "guild could not read the hook input; the edit is blocked" },
};

/** Answer to a session that is not a Worker (no GUILD_TICKET), per event; `{}` when not listed. */
const NOT_A_WORKER: Record<string, HookOutput> = {
  "pre-tool-use": {
    decision: "deny",
    reason: "this folder belongs to a Guildhall Worker and its Rails are on; Workers are started by the Runner (GUILD_TICKET is not set), so work elsewhere",
  },
};

async function readStdin(): Promise<string> {
  let data = "";
  for await (const chunk of process.stdin) data += chunk;
  return data;
}

/**
 * Debug recorder: with GUILD_HOOK_LOG=<file>, append what the harness sent
 * (raw, unparsed), what guild answered, and the GUILD_* env the hook saw.
 * Off unless set; used to confirm the harness's real payloads (ticket 12).
 */
function record(event: string, input: string, output: HookOutput): void {
  const file = process.env.GUILD_HOOK_LOG;
  if (!file) return;
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith("GUILD_") && k !== "GUILD_HOOK_LOG"));
  try {
    appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), event, input, output, env }) + "\n");
  } catch (err) {
    console.error(`guild hook: could not write GUILD_HOOK_LOG: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export const hookCommand: Command = {
  name: "hook",
  usage: "hook <event> [--harness <agy|claude-code|opencode>]",
  summary: `Run a Rail on hook JSON from stdin (${Object.keys(HANDLERS).join(", ")})`,
  async run(args) {
    const [event, ...rest] = args;
    const handler = event === undefined ? undefined : HANDLERS[event];
    if (!handler) {
      console.error(`guild hook: unknown event: ${event ?? "(none)"}. Known: ${Object.keys(HANDLERS).join(", ")}`);
      return 1;
    }
    const parsedHarness = parseHarnessFlag(rest);
    if ("error" in parsedHarness) {
      console.error(`guild hook: ${parsedHarness.error}`);
      return 1;
    }
    const codec = codecFor(parsedHarness.harness);
    /**
     * GUILD_TICKET is set only for Workers: the Runner launches every Worker with it.
     * These hooks are written only into Worker folders (`guild adapter
     * worker-hooks`), so a session there without GUILD_TICKET was not started by
     * the Runner: PreToolUse refuses it every tool (agy reads a missing decision as deny; see adapters/agy/FACTS.md), and
     * the other events have nothing to say.
     */
    if (!process.env.GUILD_TICKET) {
      process.stdout.write(JSON.stringify(codec.encode(event, NOT_A_WORKER[event] ?? {})) + "\n");
      return 0;
    }
    let output: HookOutput;
    /** Reading is inside the try too: a stdin that fails to read still gets an answer. */
    let stdin = "";
    try {
      stdin = await readStdin();
      output = codec.encode(event, await handler(codec.decode(stdin)));
    } catch (err) {
      console.error(`guild hook ${event}: ${err instanceof Error ? err.message : String(err)}`);
      output = codec.encode(event, FAIL_CLOSED[event] ?? {});
    }
    record(event, stdin, output);
    process.stdout.write(JSON.stringify(output) + "\n");
    return 0;
  },
};
