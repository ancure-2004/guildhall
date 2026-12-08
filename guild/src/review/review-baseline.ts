/**
 * What the Reviewer itself changed (day-4 ticket 18). The Ticket's copy already holds the Builder's diff, so a Reviewer's Stop is not judged
 * on the copy's changes from the base. Before the Reviewer starts, the Runner writes `baseline.json` into its review folder: every file the
 * copy had changed (copyChanges, which never runs the copy's git) with a fingerprint of its content now. The Reviewer's own Stop hook
 * fingerprints the same files again, plus any file the copy's git now lists as changed and the baseline lacks that was modified after
 * the baseline was written (the two lists are made differently, ignore rules and all, so an older git-only file was there before the
 * Reviewer started and is not its change); any difference is the Reviewer's own change.
 * The folder is bound read-only for the Reviewer, so it cannot edit the baseline. A fingerprint is the sha256 of a file's content, `link
 * <target>` for a symlink, `big <size>` for a file over HASH_CAP (not read), `other` for anything else, `gone` when missing.
 */
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readlinkSync, statSync } from "node:fs";
import { join } from "node:path";
import { HASH_CAP } from "../tickets/copy-changes.ts";

/** Each file's fingerprint by path (relative to the copy). */
export type Baseline = Record<string, string>;

/** The file name of the baseline in a review folder. */
export const BASELINE_FILE = "baseline.json";

/** One path's fingerprint in `root`. */
export function fingerprint(root: string, path: string): string {
  const stat = lstatSync(join(root, path), { throwIfNoEntry: false });
  if (stat === undefined) return "gone";
  if (stat.isSymbolicLink()) return `link ${readlinkSync(join(root, path))}`;
  if (!stat.isFile()) return "other";
  if (stat.size > HASH_CAP) return `big ${stat.size}`;
  return createHash("sha256").update(readFileSync(join(root, path))).digest("hex");
}

/** The baseline of `files` (paths in the copy) as the text of `baseline.json`; the Runner saves it (runner/state.ts owns the file). */
export function baselineText(root: string, files: string[]): string {
  const baseline: Baseline = Object.fromEntries(files.map((f) => [f, fingerprint(root, f)]));
  return JSON.stringify(baseline);
}

/** The baseline in `dir`, or undefined when it is missing or not a baseline. */
function readBaseline(dir: string): Baseline | undefined {
  try {
    const raw: unknown = JSON.parse(readFileSync(join(dir, BASELINE_FILE), "utf8"));
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
    const entries = Object.entries(raw);
    return entries.every(([, v]) => typeof v === "string") ? (raw as Baseline) : undefined;
  } catch {
    return undefined;
  }
}

/** What the Reviewer changed (sorted paths), or undefined when `dir` holds no baseline: a baseline file whose fingerprint in `root` differs, or a file in `current` (the copy's git listing) the baseline lacks that was modified after the baseline was written. */
export function reviewerChanges(dir: string, root: string, current: string[]): string[] | undefined {
  const baseline = readBaseline(dir);
  if (baseline === undefined) return undefined;
  const written = statSync(join(dir, BASELINE_FILE)).mtimeMs;
  const changed = Object.keys(baseline).filter((p) => fingerprint(root, p) !== baseline[p]);
  const added = current.filter((p) => baseline[p] === undefined && newerThan(join(root, p), written));
  return [...new Set([...changed, ...added])].sort();
}

/** Whether `path` (not followed) was modified at or after `ms` (at: some file systems keep whole seconds, and the Gate runs between the Builder's last write and the baseline); a path that is gone was not. */
function newerThan(path: string, ms: number): boolean {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  return stat !== undefined && stat.mtimeMs >= ms;
}
