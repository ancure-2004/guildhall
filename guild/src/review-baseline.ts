/**
 * What the Reviewer itself changed (day-4 ticket 18). The Ticket's copy already holds the Builder's diff, so a Reviewer's Stop is not judged
 * on the copy's changes from the base. Before the Reviewer starts, the Runner writes `baseline.json` into its review folder: every file the
 * copy had changed (copyChanges, which never runs the copy's git) with a fingerprint of its content now. The Reviewer's own Stop hook
 * fingerprints the same files again, plus any file the copy's git now lists as changed, and any difference is the Reviewer's own change.
 * The folder is bound read-only for the Reviewer, so it cannot edit the baseline. A fingerprint is the sha256 of a file's content, `link
 * <target>` for a symlink, `big <size>` for a file over HASH_CAP (not read), `other` for anything else, `gone` when missing.
 */
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import { HASH_CAP } from "./copy-changes.ts";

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

/** The baseline of `files` (paths in the copy) as the text of `baseline.json`; the Runner saves it (runner-state.ts owns the file). */
export function baselineText(root: string, files: string[]): string {
  const baseline: Baseline = Object.fromEntries(files.map((f) => [f, fingerprint(root, f)]));
  return JSON.stringify(baseline);
}

/** The baseline in `dir`, or undefined when it is missing or not a baseline. */
export function readBaseline(dir: string): Baseline | undefined {
  try {
    const raw: unknown = JSON.parse(readFileSync(join(dir, BASELINE_FILE), "utf8"));
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
    const entries = Object.entries(raw);
    return entries.every(([, v]) => typeof v === "string") ? (raw as Baseline) : undefined;
  } catch {
    return undefined;
  }
}

/** The paths (sorted) in `current` or the baseline whose fingerprint in `root` differs from the baseline's: what the Reviewer changed. */
export function changedSinceBaseline(root: string, baseline: Baseline, current: string[]): string[] {
  const paths = new Set([...Object.keys(baseline), ...current]);
  return [...paths].filter((p) => baseline[p] === undefined || fingerprint(root, p) !== baseline[p]).sort();
}
