/**
 * Records of one Cloud Worker Attempt (Day 6 ticket C2-2, C3.2; ADR 0010): screen.txt, cloud-stop.txt,
 * cloud-progress.json and cloud-done.json in the Attempt's folder GUILD_RECORDS. This module is
 * the one writer of those files (eslint.config.js FILE_OWNERS).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CloudProgress } from "./cloud-checks.ts";

/** How many lines of stripped terminal output to keep in screen.txt: 200 lines. */
export const SCREEN_LINES = 200;

/** Write the last 200 lines of stripped screen output to screen.txt in recordsDir. */
export function writeScreenRecord(recordsDir: string, strippedScreen: string): void {
  mkdirSync(recordsDir, { recursive: true });
  const lines = strippedScreen.split("\n");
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
