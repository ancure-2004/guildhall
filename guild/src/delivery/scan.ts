/**
 * What delivery reads before anything leaves the machine (day-4 ticket 10), from the Master's copy only:
 * - tipProblem: the branch's net change is what the Gate checked, blob by blob;
 * - scanHistory: EVERY commit of the branch changes only paths the Gate listed, never a link, a submodule, a `.git` path,
 *   `.github/` or `.gitmodules`, and every blob of every commit is read in full (as UTF-8, Latin-1 and UTF-16) for private words
 *   and local folder paths;
 * - scanCommits / scanTextAndShots: commit objects, PR text slots, and screenshot bytes.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CopyChanges } from "../tickets/copy-changes.ts";
import { hitLines, holdsWord } from "../config/private-words.ts";
import { blobBytes, entriesBetween, type TipEntry } from "./git.ts";

/** The biggest blob read for the privacy check (20 MB); a bigger one Blocks. */
export const BLOB_CAP = 20 * 1024 * 1024;

/** What the checks look for: the private list (none when there is no list) and the local folders that must never appear. */
export type Privacy = { matchers: RegExp[] | undefined; roots: string[] };

/** What was found in one text: the numbers of the lines with a private word, and whether a local folder path is in it. */
export type TextHits = { lines: number[]; root: boolean };

/** A GitHub closing keyword followed by an issue reference or an issue link: it would close that issue when the PR merges. */
const CLOSING = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)(?=[\s:]+(?:[\w.-]+\/[\w.-]+)?#|[\s:]+https?:\/\/)/gi;

/** Whether a commit message would act on GitHub: a closing keyword before a reference or link, `#<digit>`, `GH-<digit>` or an @mention. */
export function githubActions(message: string): boolean {
  return /#\d|\bGH-\d|(?:^|[^\w])@\w/i.test(message) || new RegExp(CLOSING.source, "i").test(message);
}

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

/** Scan raw commit objects for private words, local paths, and GitHub-acting commit messages. */
export function scanCommits(p: Privacy, commits: Array<[string, Buffer]>): string[] {
  const hits: string[] = [];
  for (const [id, raw] of commits) {
    const found = bytesHits(p, raw);
    if (found.lines.length > 0 || found.root) hits.push(`commit ${id} (identity, headers or message)`);
    if (githubActions(raw.toString("utf8").split("\n\n").slice(1).join("\n\n"))) {
      hits.push(`commit ${id} (its message would close an issue, link a reference or mention someone on GitHub)`);
    }
  }
  return hits;
}

/** Scan raw text parts (`[label, text]`) and screenshot files for private words or local paths. */
export function scanTextAndShots(p: Privacy, parts: Array<[string, string]>, evidence: string, shotFiles: string[]): string[] {
  const hits = parts.flatMap(([label, text]) => {
    const found = textHits(p, text);
    return [...found.lines.map((n) => `${label}, line ${n}`), ...(found.root ? [`${label} (a local folder path)`] : [])];
  });
  shotFiles.forEach((file, i) => {
    try {
      const found = bytesHits(p, readFileSync(join(evidence, file)));
      if (found.lines.length > 0 || found.root) hits.push(`screenshot #${i + 1}`);
    } catch {
      hits.push(`screenshot #${i + 1}`);
    }
  });
  return hits;
}

/** The Block reason for a list of places, never the word. */
export const hitReason = (hits: string[]): string =>
  `a private word or a local folder path is in ${hits.slice(0, 10).join(", ")}${hits.length > 10 ? `, and ${hits.length - 10} more` : ""}; nothing pushed, nothing opened`;
