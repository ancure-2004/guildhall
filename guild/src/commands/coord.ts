/**
 * `guild coord <project> [--new] (<message> | --open)`: talks to a Project Coordinator
 * via a persistent local `agy` session stored in Home state, with automatic
 * Checkpoint & Rotate based on `coord.rotateHours` (default 24h) and optional interactive `--open`.
 * Headless `--resume` / `--output-format json` behaviour is documented in `adapters/agy/FACTS.md`.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Command } from "../cli.ts";
import { readConfig } from "../config/config.ts";
import { HOME_ROOT } from "../config/home-root.ts";
import { runSync } from "../runner/steps.ts";
import { projectsDir } from "../tickets/copies.ts";

const PLAIN_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const COORD_USAGE = "coord <project> [--new] (<message> | --open)";

interface CoordSession {
  conversation_id: string;
  created_at: string;
  updated_at: string;
  last_message?: string;
}

type ParsedArgs =
  | { help: true }
  | { error: string }
  | { help: false; project: string; message: string; forceNew: boolean; open: boolean };

/** Parse CLI arguments for `guild coord`. */
function parseCoordArgs(args: string[]): ParsedArgs {
  if (args.includes("--help") || args.includes("-h")) {
    return { help: true };
  }
  let forceNew = false;
  let open = false;
  const positional: string[] = [];
  for (const arg of args) {
    if (arg === "--new") {
      forceNew = true;
    } else if (arg === "--open") {
      open = true;
    } else if (arg.startsWith("--")) {
      return { error: `Unknown flag ${arg}. Usage: guild ${COORD_USAGE}` };
    } else {
      positional.push(arg);
    }
  }
  const [project, ...messageParts] = positional;
  if (!project || !PLAIN_NAME.test(project)) {
    return { error: `Usage: guild ${COORD_USAGE}` };
  }
  const message = messageParts.join(" ").trim();
  if (open) {
    if (message) {
      return { error: `Usage: guild ${COORD_USAGE}` };
    }
    return { help: false, project, message: "", forceNew, open: true };
  }
  if (!message) {
    return { error: `Usage: guild ${COORD_USAGE}` };
  }
  return { help: false, project, message, forceNew, open: false };
}

/** Read saved Coordinator session metadata, or undefined if missing or malformed. */
function readSession(sessionPath: string): CoordSession | undefined {
  if (!existsSync(sessionPath)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(sessionPath, "utf8")) as Partial<CoordSession>;
    if (
      typeof parsed.conversation_id !== "string" ||
      parsed.conversation_id.trim() === "" ||
      typeof parsed.created_at !== "string" ||
      typeof parsed.updated_at !== "string"
    ) {
      return undefined;
    }
    return {
      conversation_id: parsed.conversation_id,
      created_at: parsed.created_at,
      updated_at: parsed.updated_at,
      last_message: typeof parsed.last_message === "string" ? parsed.last_message : undefined,
    };
  } catch {
    return undefined;
  }
}

/** Append a 3-line rotation checkpoint to both `notes.md` and `MEMORY.md`. */
function appendCheckpoint(
  stateDir: string,
  existing: CoordSession,
  reason: string,
  nowIso: string,
  nextMessage: string,
): void {
  mkdirSync(stateDir, { recursive: true });
  const checkpoint =
    `\n- Checkpoint (${nowIso}, rotated ${reason}): session ${existing.conversation_id}\n` +
    `  - Last prompt: ${existing.last_message ?? "(none)"}\n` +
    `  - Next prompt: ${nextMessage}\n`;
  appendFileSync(join(stateDir, "notes.md"), checkpoint, "utf8");
  appendFileSync(join(stateDir, "MEMORY.md"), checkpoint, "utf8");
}

/** Pick the first non-empty string field from a JSON object. */
function firstString(obj: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === "string" && value.trim() !== "") return value;
  }
  return undefined;
}

/** Try to parse a JSON object from raw `agy` stdout or its last non-empty line. */
function parseJsonObject(stdout: string): Record<string, unknown> | undefined {
  const trimmed = stdout.trim();
  if (!trimmed) return undefined;
  const lines = trimmed.split("\n").map((line) => line.trim()).filter(Boolean);
  const last = lines.at(-1);
  const candidates = last && last !== trimmed ? [trimmed, last] : [trimmed];
  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      continue;
    }
  }
  return undefined;
}

/** Extract conversation ID and printable reply from `agy --output-format json` stdout. */
function parseAgyReply(stdout: string, fallbackId?: string): { conversationId?: string; reply: string } {
  const obj = parseJsonObject(stdout);
  if (!obj) {
    return { conversationId: fallbackId, reply: stdout.trim() };
  }
  const conversationId = firstString(obj, ["conversation_id", "session_id", "conversationId", "sessionId"]) ?? fallbackId;
  const reply = firstString(obj, ["result", "response", "reply", "text", "message"]) ?? stdout.trim();
  return { conversationId, reply };
}

const coord: Command = {
  name: "coord",
  usage: COORD_USAGE,
  summary: "Talk to a Project Coordinator (persistent agy session with checkpoint & rotate, or --open interactively)",
  run(args: string[]): number {
    const parsed = parseCoordArgs(args);
    if ("help" in parsed && parsed.help) {
      console.log(`Usage: guild ${COORD_USAGE}`);
      return 0;
    }
    if ("error" in parsed) {
      console.error(parsed.error);
      return 1;
    }

    const cfg = readConfig();
    if (typeof cfg === "string") {
      console.error(`guild coord: ${cfg}`);
      return 1;
    }

    const { project, message, forceNew, open } = parsed;
    const stateDir = join(HOME_ROOT, "state", "projects", project);
    const sessionPath = join(stateDir, "coord-session.json");
    const now = new Date();
    const nowIso = now.toISOString();
    const existing = readSession(sessionPath);
    const maxSessionAgeMs = cfg.coord.rotateHours * 60 * 60 * 1000;
    const ageMs = existing ? now.getTime() - Date.parse(existing.created_at) : 0;
    const shouldRotate = existing !== undefined && (forceNew || !Number.isFinite(ageMs) || ageMs > maxSessionAgeMs);
    const resumeId = !shouldRotate && existing ? existing.conversation_id : undefined;
    const modelArgs = cfg.coord.model ? ["--model", cfg.coord.model] : [];
    const projectPath = join(projectsDir(), project);
    const cwd = existsSync(projectPath) ? projectPath : HOME_ROOT;

    if (open) {
      if (shouldRotate && existing) {
        appendCheckpoint(stateDir, existing, forceNew ? "--new" : `age > ${cfg.coord.rotateHours}h`, nowIso, "(interactive --open)");
      }
      const agyArgs = [...(resumeId ? ["--resume", resumeId] : []), ...modelArgs];
      const result = runSync("agy", agyArgs, { cwd, stdio: "inherit" });
      if (result.error) {
        console.error(`guild coord: failed to start agy: ${result.error.message}`);
        return 1;
      }
      return result.status ?? 0;
    }

    const agyArgs = [...(resumeId ? ["--resume", resumeId] : []), ...modelArgs, "-p", message, "--output-format", "json"];
    const result = runSync("agy", agyArgs, { cwd, encoding: "utf8" });
    if (result.error) {
      console.error(`guild coord: failed to start agy: ${result.error.message}`);
      return 1;
    }
    if (result.status !== 0) {
      const detail = result.stderr?.trim() || result.stdout?.trim() || `exit ${String(result.status)}`;
      console.error(`guild coord: agy failed: ${detail}`);
      return result.status ?? 1;
    }

    if (shouldRotate && existing) {
      appendCheckpoint(stateDir, existing, forceNew ? "--new" : `age > ${cfg.coord.rotateHours}h`, nowIso, message);
    }

    const { conversationId, reply } = parseAgyReply(result.stdout ?? "", resumeId);
    if (conversationId) {
      mkdirSync(stateDir, { recursive: true });
      const nextSession: CoordSession = {
        conversation_id: conversationId,
        created_at: resumeId && existing ? existing.created_at : nowIso,
        updated_at: nowIso,
        last_message: message,
      };
      writeFileSync(sessionPath, `${JSON.stringify(nextSession, null, 2)}\n`, "utf8");
    }

    if (reply) {
      console.log(reply);
    }
    return 0;
  },
};

export default coord;
