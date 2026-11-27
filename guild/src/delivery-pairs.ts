/**
 * The Evidence pairs of the PR body (day-4 ticket 12, part B): one row per listed branch screenshot, its base screenshot beside it
 * when the base run made one, read from the Attempt's before.json (gate-before.ts). A base screenshot counts only when it is a
 * screenshot the base run's folder really holds (screenshotsIn), so before.json's word alone never gets a file uploaded or linked.
 */
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { errorMessage } from "./errors.ts";
import type { Shot } from "./delivery-evidence.ts";
import { asObject, readJson } from "./json.ts";
import { BEFORE_FOLDER, journeyOf, screenshotsIn } from "./screenshots.ts";

/** One journey: its name (the after screenshot without its extension), the branch's screenshot, and the base run's, or undefined for "new". */
export type PairRow = { journey: string; after: Shot; before?: Shot };

/** The pairs for an Attempt: how the base run went (before.json's baseRun, as written) and one row per listed branch screenshot. */
export type Pairs = { baseRun: string; rows: PairRow[] };

/** The rows for the listed branch screenshots, each base screenshot made by `shotOf` from its path under the Evidence folder (the same way as the branch's); undefined when the Attempt has no before.json, or the reason it cannot be used. */
export function pairsFor(evidence: string, afters: Shot[], shotOf: (file: string) => Shot): Pairs | string | undefined {
  const file = join(evidence, "before.json");
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (stat === undefined) return undefined;
  if (!stat.isFile()) return `${file} is not a regular file, so the before run's pairs are not used`;
  let raw: unknown;
  try {
    raw = readJson(file);
  } catch (err) {
    return `cannot read ${file}: ${errorMessage(err)}`;
  }
  const index = asObject(raw);
  if (typeof index?.baseRun !== "string" || !Array.isArray(index.journeys)) return `${file} is not a before index`;
  const base = new Set(screenshotsIn(join(evidence, BEFORE_FOLDER)));
  const beforeOf = new Map<string, string>();
  for (const entry of index.journeys) {
    const pair = asObject(entry);
    if (typeof pair?.after === "string" && typeof pair.before === "string" && pair.before !== "new" && base.has(pair.before)) beforeOf.set(pair.after, pair.before);
  }
  const rows = afters.map((after): PairRow => {
    const rel = beforeOf.get(after.file);
    return { journey: journeyOf(after.file), after, ...(rel === undefined ? {} : { before: shotOf(`${BEFORE_FOLDER}/${rel}`) }) };
  });
  return { baseRun: index.baseRun, rows };
}
