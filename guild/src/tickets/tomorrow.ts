/**
 * Owner of `backlog/tomorrow.md`: plain-text notes saved today and shown by `guild today`.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { backlogDir } from "./backlog.ts";

/** The tomorrow notes file: tomorrow.md in the Home's Backlog directory. */
export function tomorrowFile(): string {
  return join(backlogDir(), "tomorrow.md");
}

/** Non-empty trimmed lines from tomorrow.md, or [] when absent/empty. */
export function readTomorrowNotes(): string[] {
  const file = tomorrowFile();
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "");
}

/** Append one plain-text line to tomorrow.md, creating it if needed. */
export function appendTomorrowNote(line: string): void {
  const file = tomorrowFile();
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${line}\n`, "utf8");
}

/** Delete tomorrow.md if it exists. */
export function clearTomorrowNotes(): void {
  rmSync(tomorrowFile(), { force: true });
}
