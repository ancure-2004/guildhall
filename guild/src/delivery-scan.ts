/**
 * What delivery reads before anything leaves the machine (day-4 ticket 10), from the Master's copy only:
 * - tipProblem: the branch's net change is what the Gate checked, blob by blob;
 * - scanHistory: EVERY commit of the branch (the Worker's small commits are kept, so all are pushed) changes only paths the Gate
 *   listed, never a link, a submodule, a `.git` path, `.github/` or `.gitmodules`, and every blob of every commit is read in full
 *   (as UTF-8, Latin-1 and UTF-16, so a word in a binary file or another encoding is still found) for a word of the private list
 *   and for the Home's, the copies' and the user's folder paths. A blob that cannot be read, or is over BLOB_CAP, Blocks: it is
 *   never skipped. Reasons name places, never the word, and a file whose own name is private is not named.
 */
import type { CopyChanges } from "./copy-changes.ts";
import { blobBytes, entriesBetween, type TipEntry } from "./delivery-git.ts";
import { hitLines, holdsWord } from "./private-words.ts";

/** The biggest blob read for the privacy check (20 MB); a bigger one Blocks. */
export const BLOB_CAP = 20 * 1024 * 1024;

/** What the checks look for: the private list (none when there is no list) and the local folders that must never appear. */
export type Privacy = { matchers: RegExp[] | undefined; roots: string[] };

/** What was found in one text: the numbers of the lines with a private word, and whether a local folder path is in it. */
export type TextHits = { lines: number[]; root: boolean };

/** A path git or GitHub treats specially: a `.git` part, `.github/` (a workflow runs with the repo's secrets once pushed) or `.gitmodules`. */
export function forbiddenPath(path: string): string | undefined {
  const parts = path.toLowerCase().split("/");
  if (parts.some((p) => p === ".git")) return "a git folder path";
  if (parts[0] === ".github") return ".github/ (a workflow there runs with the repo's secrets as soon as the branch lands)";
  if (parts[parts.length - 1] === ".gitmodules") return ".gitmodules";
  return undefined;
}

/** The private-list lines and the local-folder test of one text. */
export function textHits(p: Privacy, text: string): TextHits {
  return { lines: p.matchers === undefined ? [] : hitLines(p.matchers, text), root: p.roots.some((r) => text.includes(r)) };
}

/** The same for raw bytes, read three ways: UTF-8, Latin-1 and UTF-16 (little endian). */
export function bytesHits(p: Privacy, bytes: Buffer): TextHits {
  const lines = new Set<number>();
  let root = false;
  for (const coding of ["utf8", "latin1", "utf16le"] as const) {
    const hits = textHits(p, bytes.toString(coding));
    hits.lines.forEach((n) => lines.add(n));
    root = root || hits.root;
  }
  return { lines: [...lines].sort((a, b) => a - b), root };
}

/** `path`, or a stand-in when the path itself holds a private word, so a reason never echoes it. */
export function shown(p: Privacy, path: string): string {
  return p.matchers !== undefined && holdsWord(p.matchers, path) ? "a file whose name is private" : path;
}

/** Why the branch's net change (base to tip) is not what the Gate checked, or undefined when it is. */
export function tipProblem(entries: TipEntry[], changes: CopyChanges, p: Privacy): string | undefined {
  for (const e of entries) {
    const seen = changes.signature.get(e.path);
    const same = e.status === "D" ? seen === "gone" : (e.mode === "100644" || e.mode === "100755") && seen === `${e.mode} ${e.id}`;
    if (!same) return `${shown(p, e.path)} is in the branch but is not what the Gate checked (a file past the base's .gitignore, a link or another version): nothing pushed`;
  }
  const inTip = new Set(entries.map((e) => e.path));
  const left = changes.files.find((f) => !inTip.has(f));
  return left === undefined ? undefined : `${shown(p, left)} was changed in the copy but is not committed on the branch: nothing pushed`;
}

/** The result of reading the whole history: a reason to Block, or the places that hold a private word or a local folder path. */
export type HistoryScan = { problem: string } | { hits: string[] };

/** Read every commit of the branch (see the file's header). */
export function scanHistory(master: string, base: string, commits: Array<[string, string]>, changes: CopyChanges, p: Privacy): HistoryScan {
  const checked = new Set(changes.files);
  const hits: string[] = [];
  const blobs = new Map<string, TextHits | undefined>();
  for (const [id, parent] of commits) {
    const at = id.slice(0, 8);
    const entries = entriesBetween(master, parent === undefined ? base : parent, id);
    if (entries === undefined) return { problem: `commit ${at} could not be read, so nothing is pushed` };
    entries.forEach((e, i) => {
      if (p.matchers !== undefined && holdsWord(p.matchers, e.path)) hits.push(`the name of file #${i + 1} in commit ${at}`);
    });
    for (const e of entries) {
      const bad = forbiddenPath(e.path);
      if (bad !== undefined) return { problem: `commit ${at} changes ${bad}, which is never pushed by the Runner: nothing pushed` };
      if (!checked.has(e.path)) return { problem: `commit ${at} changes ${shown(p, e.path)}, which the Gate did not check: nothing pushed` };
      if (e.status === "D") continue;
      if (e.mode !== "100644" && e.mode !== "100755") return { problem: `commit ${at} adds ${shown(p, e.path)} as a link, a submodule or another non-file: nothing pushed` };
      if (!blobs.has(e.id)) {
        const bytes = blobBytes(master, e.id, BLOB_CAP);
        blobs.set(e.id, bytes === undefined ? undefined : bytesHits(p, bytes));
      }
      const found = blobs.get(e.id);
      if (found === undefined) return { problem: `${shown(p, e.path)} (commit ${at}) cannot be read in full or is over ${BLOB_CAP / 1024 / 1024} MB, so the privacy check cannot be done: nothing pushed` };
      for (const line of found.lines) hits.push(`${shown(p, e.path)}:${line} (commit ${at})`);
      if (found.root) hits.push(`${shown(p, e.path)} (commit ${at}) holds a local folder path`);
    }
  }
  return { hits };
}
