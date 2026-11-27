/**
 * The Evidence pairs of the PR body (day-4 ticket 12, part B): one row per listed branch screenshot, its base screenshot beside it
 * when the base run made one, read from the Attempt's before.json (gate-before.ts). A base screenshot counts only when it is a
 * screenshot the base run's folder really holds (screenshotsIn), so before.json's word alone never gets a file uploaded or linked.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { errorMessage } from "./errors.ts";
import { screenshotsIn, shotTarget, type Shot } from "./delivery-evidence.ts";
import { asObject, readJson } from "./json.ts";

/** One journey: its name (the after screenshot without its extension), the branch's screenshot, and the base run's, or undefined for "new". */
export type PairRow = { journey: string; after: Shot; before?: Shot };

/** The pairs for an Attempt: how the base run went (before.json's baseRun, as written) and one row per listed branch screenshot. */
export type Pairs = { baseRun: string; rows: PairRow[] };

/** The journey a screenshot belongs to: its path without the extension (`checkout/cart.png` is `checkout/cart`). */
const journeyOf = (rel: string): string => rel.replace(/\.[^./]+$/, "");

/** The rows for the listed branch screenshots; undefined when the Attempt has no before.json, or the reason it cannot be read. */
export function pairsFor(evidence: string, repo: string, project: string, ticket: string, attempt: number, afters: Shot[]): Pairs | string | undefined {
  const file = join(evidence, "before.json");
  if (!existsSync(file)) return undefined;
  let raw: unknown;
  try {
    raw = readJson(file);
  } catch (err) {
    return `cannot read ${file}: ${errorMessage(err)}`;
  }
  const index = asObject(raw);
  if (typeof index?.baseRun !== "string" || !Array.isArray(index.journeys)) return `${file} is not a before index`;
  const base = new Set(screenshotsIn(join(evidence, "before")));
  const beforeOf = new Map<string, string>();
  for (const entry of index.journeys) {
    const pair = asObject(entry);
    if (typeof pair?.after === "string" && typeof pair.before === "string" && pair.before !== "new" && base.has(pair.before)) beforeOf.set(pair.after, pair.before);
  }
  const rows = afters.map((after): PairRow => {
    const rel = beforeOf.get(after.file);
    if (rel === undefined) return { journey: journeyOf(after.file), after };
    const file = `before/${rel}`;
    return { journey: journeyOf(after.file), after, before: { file, ...shotTarget(repo, project, ticket, attempt, file) } };
  });
  return { baseRun: index.baseRun, rows };
}
