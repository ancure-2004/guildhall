/**
 * The diff a Reviewer is given (day-4 ticket 09): what the Ticket's copy changed since the base, built from the Gate's trusted list
 * of changed files (copy-changes.ts) and never from the copy's own git. Each changed file's base text (read from the Master's copy)
 * is diffed against the copy's file in a throwaway repo (neutral-repo.ts) with three lines of context, so no config or attribute of
 * the copy is read. A file that is not a regular file reachable without a link, or is over READ_CAP, or is binary, is named with a
 * note instead of a diff. A file's diff is cut at FILE_CAP characters. Nothing is written here.
 */
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { baseText, READ_CAP, type CopyChanges } from "../tickets/copy-changes.ts";
import { neutralRepo } from "../project/neutral-repo.ts";
import { reachableWithoutLinks } from "../sandbox/regular-file.ts";

/** One file's diff is cut at this many characters (100 KB). */
const FILE_CAP = 100 * 1024;

/** The copy's file as bytes: "" when it is gone, or the reason (a string starting with `\0`) it cannot be shown. */
function nowText(copy: string, file: string): Buffer | string {
  const stat = reachableWithoutLinks(copy, file, false) ? lstatSync(join(copy, file), { throwIfNoEntry: false }) : undefined;
  if (stat === undefined) return reachableWithoutLinks(copy, file, false) ? "" : "\0is not a regular file (a link, a folder or a special file)";
  if (stat.size > READ_CAP) return "\0is too big to show";
  try {
    return readFileSync(join(copy, file));
  } catch {
    return "\0could not be read";
  }
}

/** The unified diff of every changed file, or undefined when the base's text cannot be read or git fails. */
export function reviewDiff(changes: CopyChanges): string | undefined {
  const repo = neutralRepo();
  try {
    const parts: string[] = [];
    for (const file of changes.files) {
      const before = baseText(changes, file);
      if (before === undefined) return undefined;
      const now = nowText(changes.copy, file);
      if (typeof now === "string" && now.startsWith("\0")) {
        parts.push(`${file}: changed, but it ${now.slice(1)}\n`);
        continue;
      }
      repo.put("before", before);
      repo.put("after", now);
      const r = repo.run(["diff", "--no-index", "--no-ext-diff", "--no-textconv", "--no-color", "-U3", "--", "before", "after"]);
      if (r.status !== 0 && r.status !== 1) return undefined;
      const at = r.stdout.indexOf("\n@@");
      const head = `diff --git a/${file} b/${file}\n--- ${changes.baseIds.has(file) ? `a/${file}` : "/dev/null"}\n+++ ${now.length === 0 && changes.baseIds.has(file) ? "/dev/null" : `b/${file}`}\n`;
      if (at === -1) parts.push(`${file}: changed, but it is binary or only its mode changed\n`);
      else parts.push(head + r.stdout.slice(at + 1).slice(0, FILE_CAP) + "\n");
    }
    return parts.join("");
  } finally {
    repo.done();
  }
}
