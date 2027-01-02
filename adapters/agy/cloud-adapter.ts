/**
 * Headless 3-action CloudAdapter for agy (step2-cloud-worker-adapter.2).
 * Supports `start`, `status`, and `followup` using `agy --output-format json`
 * (see adapters/agy/FACTS.md [HR] for the confirmed agy 1.6.6 JSON shape).
 */
import { resolve } from "node:path";
import { exec } from "../../guild/src/runner/steps.ts";
import { readSessionRecord, writeSessionRecord } from "./cloud-records.ts";

export type SessionStatus = "running" | "done" | "failed";

export type SessionState = {
  conversation_id: string | null;
  status: SessionStatus;
  response?: string;
  num_turns?: number;
  duration_seconds?: number;
  usage?: Record<string, unknown>;
  error?: string;
};

type AgyJsonOutput = {
  conversation_id?: string;
  status?: string;
  response?: string;
  duration_seconds?: number;
  num_turns?: number;
  usage?: Record<string, unknown>;
};

export type StartOptions = {
  stateDir: string;
  prompt: string;
  timeout?: string;
  model?: string;
  remoteAgent?: boolean;
  project?: string;
  cwd?: string;
};

export type FollowupOptions = {
  stateDir: string;
  id: string;
  prompt: string;
  timeout?: string;
  model?: string;
  remoteAgent?: boolean;
  project?: string;
  cwd?: string;
};

function saveSession(stateDir: string, id: string, state: SessionState): void {
  writeSessionRecord(stateDir, id, state);
}

/** Default `--print-timeout` for headless Worker turns (`adapters/agy/FACTS.md` [HR]). */
export const DEFAULT_CLOUD_TIMEOUT = "20m";

function buildAgyArgs(opts: {
  prompt: string;
  timeout?: string;
  model?: string;
  remoteAgent?: boolean;
  project?: string;
  resumeId?: string;
}): string[] {
  const args: string[] = [];
  if (opts.remoteAgent) {
    args.push("--remote-agent");
    if (opts.project) args.push("--project", opts.project);
  }
  if (opts.model) args.push("--model", opts.model);
  args.push("--output-format", "json");
  args.push("--print-timeout", opts.timeout ?? DEFAULT_CLOUD_TIMEOUT);
  if (opts.resumeId) args.push("--resume", opts.resumeId);
  args.push("-p", opts.prompt);
  return args;
}

function parseAgyJson(raw: string): { ok: true; data: AgyJsonOutput } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "malformed JSON: empty output from agy" };
  }
  const lastLine = trimmed.split("\n").pop() ?? trimmed;
  try {
    const parsed: unknown = JSON.parse(lastLine);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: "malformed JSON: expected object from agy" };
    }
    return { ok: true, data: parsed };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `malformed JSON from agy: ${msg}` };
  }
}

async function runAgyTurn(
  stateDir: string,
  cwd: string,
  args: string[],
  knownId: string | null,
): Promise<SessionState> {
  const res = await exec("agy", args, cwd, process.env);
  if (res.error !== undefined || res.status !== 0) {
    const detail = res.error ?? (res.output.trim() || `agy exited with status ${String(res.status)}`);
    const failed: SessionState = {
      conversation_id: knownId,
      status: "failed",
      error: detail,
    };
    if (knownId) saveSession(stateDir, knownId, failed);
    return failed;
  }

  const parsed = parseAgyJson(res.output);
  if (!parsed.ok) {
    const failed: SessionState = {
      conversation_id: knownId,
      status: "failed",
      error: parsed.error,
    };
    if (knownId) saveSession(stateDir, knownId, failed);
    return failed;
  }

  const { data } = parsed;
  const id = data.conversation_id ?? knownId;
  if (!id) {
    return {
      conversation_id: null,
      status: "failed",
      error: "malformed JSON from agy: missing conversation_id",
    };
  }

  const isSuccess = (data.status ?? "SUCCESS").toUpperCase() === "SUCCESS";
  const state: SessionState = {
    conversation_id: id,
    status: isSuccess ? "done" : "failed",
    response: data.response,
    num_turns: data.num_turns,
    duration_seconds: data.duration_seconds,
    usage: data.usage,
    ...(isSuccess ? {} : { error: `agy returned status ${data.status ?? "UNKNOWN"}` }),
  };
  saveSession(stateDir, id, state);
  return state;
}

export async function startSession(opts: StartOptions): Promise<SessionState> {
  const args = buildAgyArgs({
    prompt: opts.prompt,
    timeout: opts.timeout,
    model: opts.model,
    remoteAgent: opts.remoteAgent,
    project: opts.project,
  });
  return runAgyTurn(opts.stateDir, opts.cwd ?? process.cwd(), args, null);
}

export function getSessionStatus(stateDir: string, id: string): SessionState {
  const raw = readSessionRecord(stateDir, id);
  if (raw === undefined) {
    return { conversation_id: id, status: "failed", error: `session not found: ${id}` };
  }
  try {
    return JSON.parse(raw) as SessionState;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { conversation_id: id, status: "failed", error: `corrupt session state: ${msg}` };
  }
}

export async function followupSession(opts: FollowupOptions): Promise<SessionState> {
  const args = buildAgyArgs({
    prompt: opts.prompt,
    timeout: opts.timeout,
    model: opts.model,
    remoteAgent: opts.remoteAgent,
    project: opts.project,
    resumeId: opts.id,
  });
  return runAgyTurn(opts.stateDir, opts.cwd ?? process.cwd(), args, opts.id);
}

function readFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

async function main(): Promise<void> {
  const [action, ...rest] = process.argv.slice(2);
  const stateDir = readFlag(rest, "--state-dir") ?? process.env.GUILD_CLOUD_STATE_DIR ?? resolve(".guild-cloud-state");
  const timeout = readFlag(rest, "--timeout");
  const model = readFlag(rest, "--model");
  const project = readFlag(rest, "--project");
  const remoteAgent = rest.includes("--remote-agent");
  const prompt = readFlag(rest, "--prompt");
  const id = readFlag(rest, "--id");

  let result: SessionState;
  if (action === "start") {
    if (!prompt) {
      result = { conversation_id: null, status: "failed", error: "missing required --prompt" };
    } else {
      result = await startSession({ stateDir, prompt, timeout, model, remoteAgent, project });
    }
  } else if (action === "status") {
    if (!id) {
      result = { conversation_id: null, status: "failed", error: "missing required --id" };
    } else {
      result = getSessionStatus(stateDir, id);
    }
  } else if (action === "followup") {
    if (!id || !prompt) {
      result = { conversation_id: id ?? null, status: "failed", error: "followup requires --id and --prompt" };
    } else {
      result = await followupSession({ stateDir, id, prompt, timeout, model, remoteAgent, project });
    }
  } else {
    result = { conversation_id: null, status: "failed", error: `unknown action: ${action ?? "(none)"}` };
  }

  process.stdout.write(`${JSON.stringify(result)}\n`);
  process.exitCode = result.status === "failed" ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void main();
}
