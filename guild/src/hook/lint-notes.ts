/**
 * Lint notes waiting for a Worker's next model call (ticket 15). PostToolUse
 * notes each edited file that had findings; PostInvocation takes the noted
 * files, lints them again and hands the current findings to the model (agy
 * drops what PostToolUse answers, ticket 12); Stop clears the conversation's notes.
 *
 * Layout: <state>/lint-notes/<conversationId>/<encoded file>.note, holding the
 * findings for one Project file as PostToolUse saw them, one per line (kept
 * for debugging; delivery lints the file again). One file per (conversation,
 * edited file) means overlapping hook processes never read-modify-write a
 * shared file: a save writes a temp file and renames it into place (readers
 * see the old or the new note, never half of one), and a take renames each
 * note to a private name before removing it, so a note is taken at most once.
 */
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { stateDir } from "../config/state.ts";

const NOTE = ".note";

/** agy's conversationIds are UUIDs; anything that could leave the folder is refused. */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function conversationDir(conversationId: string): string {
  if (!SAFE_ID.test(conversationId)) throw new Error(`conversationId ${JSON.stringify(conversationId)} is not a safe folder name`);
  return join(stateDir(), "lint-notes", conversationId);
}

const notePath = (dir: string, file: string) => join(dir, encodeURIComponent(file) + NOTE);
const unique = () => `.${process.pid}-${randomUUID()}`;

/**
 * Replace the saved findings for `file` (Project-relative) in this
 * conversation. No findings clears them, so a file fixed by a later edit is
 * never reported stale.
 */
export function saveLintNotes(conversationId: string, file: string, findings: string[]): void {
  const dir = conversationDir(conversationId);
  const path = notePath(dir, file);
  if (findings.length === 0) {
    rmSync(path, { force: true });
    return;
  }
  mkdirSync(dir, { recursive: true });
  const tmp = path + unique() + ".tmp";
  writeFileSync(tmp, findings.join("\n") + "\n");
  renameSync(tmp, path);
}

/** Take (remove) every note of this conversation; returns the noted Project files, sorted. */
export function takeLintNotes(conversationId: string): string[] {
  const dir = conversationDir(conversationId);
  let names: string[];
  try {
    names = readdirSync(dir).filter((n) => n.endsWith(NOTE));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
  const files: string[] = [];
  for (const name of names) {
    const taken = join(dir, name + unique() + ".taken");
    try {
      renameSync(join(dir, name), taken);
    } catch (err) {
      /** Cleared or taken meanwhile by another hook process. */
      if ((err as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw err;
    }
    files.push(decodeURIComponent(name.slice(0, -NOTE.length)));
    rmSync(taken, { force: true });
  }
  return files.sort((a, b) => a.localeCompare(b));
}

/** Drop every note of this conversation (its Worker stopped). */
export function clearLintNotes(conversationId: string): void {
  rmSync(conversationDir(conversationId), { recursive: true, force: true });
}
