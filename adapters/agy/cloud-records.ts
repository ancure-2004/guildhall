/**
 * Records of one Cloud Worker Attempt (Day 6 ticket C2-2, C3.2; ADR 0010): screen.txt, cloud-stop.txt,
 * cloud-progress.json and cloud-done.json in the Attempt's folder GUILD_RECORDS. This module is
 * the one writer of those files (eslint.config.js FILE_OWNERS).
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { CloudProgress } from "./cloud-checks.ts";
import { cleanScreenLines } from "./cloud-screen.ts";

/** How many lines of stripped terminal output to keep in screen.txt: 200 lines. */
export const SCREEN_LINES = 200;

/** Write the last 200 lines of stripped screen output to screen.txt in recordsDir, without spinner redraws (cleanScreenLines). */
export function writeScreenRecord(recordsDir: string, strippedScreen: string): void {
  mkdirSync(recordsDir, { recursive: true });
  const lines = cleanScreenLines(strippedScreen.split(/\r?\n/));
  const tail = lines.length > SCREEN_LINES ? lines.slice(-SCREEN_LINES) : lines;
  writeFileSync(join(recordsDir, "screen.txt"), tail.join("\n"));
}

/** Write the stop reason to cloud-stop.txt in recordsDir. */
export function writeStopRecord(recordsDir: string, reason: string): void {
  mkdirSync(recordsDir, { recursive: true });
  writeFileSync(join(recordsDir, "cloud-stop.txt"), `${reason.trim()}\n`);
}

/** Write cloud-progress.json holding progress info to recordsDir. */
export function writeProgressRecord(recordsDir: string, progress: CloudProgress): void {
  mkdirSync(recordsDir, { recursive: true });
  writeFileSync(join(recordsDir, "cloud-progress.json"), JSON.stringify(progress, null, 2) + "\n");
}

/** Append the Worker's final message to worker.log in recordsDir, where delivery reads its PR summary. Appends (O_APPEND), so it never
 * truncates what the Runner wrote to the log; the Adapter calls it only on the success path, when it writes nothing else to the log. */
export function writeFinalMessage(recordsDir: string, message: string): void {
  if (message.trim() === "") return;
  mkdirSync(recordsDir, { recursive: true });
  appendFileSync(join(recordsDir, "worker.log"), `${message}\n`);
}

/** Record written when a Cloud Worker finishes and its branch is confirmed on origin. */
export type CloudDone = {
  branch: string;
  commit: string;
};

/** Write cloud-done.json holding branch and commit sha to recordsDir. */
export function writeDoneRecord(recordsDir: string, done: CloudDone): void {
  mkdirSync(recordsDir, { recursive: true });
  writeFileSync(join(recordsDir, "cloud-done.json"), JSON.stringify(done, null, 2) + "\n");
}

function sessionRecordPath(stateDir: string, id: string): string {
  const safeId = id.replace(/[^a-zA-Z0-9._-]/g, "_");
  return join(stateDir, `${safeId}.json`);
}

/** Write a headless CloudAdapter session state JSON file to stateDir. */
export function writeSessionRecord(stateDir: string, id: string, state: unknown): void {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(sessionRecordPath(stateDir, id), `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

/** Read a headless CloudAdapter session state JSON file from stateDir, or undefined if missing. */
export function readSessionRecord(stateDir: string, id: string): string | undefined {
  const path = sessionRecordPath(stateDir, id);
  if (!existsSync(path)) return undefined;
  return readFileSync(path, "utf8");
}

/** Read the saved Cloud Worker conversation ID for this Ticket, if any. */
export function readConversationId(records: string): string | undefined {
  try {
    const id = readFileSync(join(dirname(records), "cloud-conversation.txt"), "utf8").trim();
    return id || undefined;
  } catch {
    return undefined;
  }
}

/** Read the newest `conversationId` from `<cloudGemini>/antigravity-cli/history.jsonl`, or undefined. */
function conversationIdFromHistory(cloudGemini: string): string | undefined {
  const historyPath = join(cloudGemini, "antigravity-cli", "history.jsonl");
  if (!existsSync(historyPath)) return undefined;
  try {
    const lines = readFileSync(historyPath, "utf8").split("\n");
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (!line) continue;
      try {
        const entry = JSON.parse(line) as { conversationId?: unknown };
        if (typeof entry.conversationId === "string" && entry.conversationId.trim() !== "") {
          return entry.conversationId.trim();
        }
      } catch {
        continue;
      }
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/** Find the newest conversation ID in `history.jsonl` or `<cloudGemini>/antigravity-cli/conversations/*.db` and save it for Attempt 2+. */
export function saveConversationId(records: string, cloudGemini: string): void {
  const fromHistory = conversationIdFromHistory(cloudGemini);
  if (fromHistory !== undefined) {
    writeFileSync(join(dirname(records), "cloud-conversation.txt"), `${fromHistory}\n`);
    return;
  }
  const convDir = join(cloudGemini, "antigravity-cli", "conversations");
  if (!existsSync(convDir)) return;
  try {
    const dbs = readdirSync(convDir)
      .filter((f) => f.endsWith(".db"))
      .map((f) => ({ id: f.slice(0, -3), mtime: statSync(join(convDir, f)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
    if (dbs.length > 0 && dbs[0].id) {
      writeFileSync(join(dirname(records), "cloud-conversation.txt"), `${dbs[0].id}\n`);
    }
  } catch {
    return;
  }
}
