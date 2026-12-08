/**
 * Screenshots and before/after pairs in a PR (day-4 tickets 10 and 12): the image files the Verifier left in the passing
 * Attempt's Evidence folder (plus the base run's `before/` folder from gate/before.ts) are paired from `before.json`,
 * checked for path collisions, recorded in `delivered.json` before upload, and uploaded to the private Evidence repo named
 * in `<state>/delivery.json` with `gh api`.
 */
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { errorMessage } from "../config/errors.ts";
import { asObject, readJson } from "../config/json.ts";
import { tailOrWithheld } from "../config/private-words.ts";
import { writeRunFile } from "../runner/state.ts";
import { exec, howItEnded, reasonTail } from "../runner/steps.ts";
import { BEFORE_FOLDER, journeyOf, screenshotsIn } from "../tickets/screenshots.ts";
import { stateDir } from "../config/state.ts";

/** How long one screenshot upload may take: 2 minutes. */
const UPLOAD_TIMEOUT_MS = 120_000;

/** The most screenshots one PR links. */
export const MAX_SHOTS = 30;

/** The Home's delivery settings: the private Evidence repo, when there is one. */
export type DeliverySettings = { evidenceRepo?: string };

/** The settings, `{}` when there is no file, or the reason the file is refused. */
export function deliverySettings(): DeliverySettings | string {
  const file = join(stateDir(), "delivery.json");
  if (!existsSync(file)) return {};
  let raw: unknown;
  try {
    raw = readJson(file);
  } catch (err) {
    return `cannot read ${file}: ${errorMessage(err)}`;
  }
  const repo = asObject(raw)?.evidenceRepo;
  if (repo === undefined) return {};
  if (typeof repo !== "string" || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return `evidenceRepo in ${file} must be "owner/name"`;
  return { evidenceRepo: repo };
}

/** The one line that says how to turn screenshots on. */
export const EVIDENCE_REPO_HELP = 'the Verifier left screenshots but no Evidence repo is set: put {"evidenceRepo": "owner/name"} (a private repo) in state/delivery.json';

/** A path in the Evidence repo made of safe characters only. */
function safePath(path: string): string {
  return path.replace(/[^A-Za-z0-9._/-]/g, "_").split("/").filter((p) => p !== "" && p !== "." && p !== "..").join("/");
}

/** One screenshot to upload: its path in the attempt's Evidence folder (`file`), where it goes in the Evidence repo and the link the body uses. */
export type Shot = { file: string; name: string; path: string; url: string };

/** One journey: its name (the after screenshot without its extension), the branch's screenshot, and the base run's, or undefined for "new". */
export type PairRow = { journey: string; after: Shot; before?: Shot };

/** The pairs for an Attempt: how the base run went (before.json's baseRun, as written) and one row per listed branch screenshot. */
export type Pairs = { baseRun: string; rows: PairRow[] };

/** Prepared Evidence for a PR: listed branch shots, overflow count, optional before/after pairs, and deduplicated upload targets. */
export type EvidencePlan = { listed: Shot[]; moreScreenshots: number; pairs: Pairs | undefined; uploads: Shot[] };

/** Where one screenshot lives in the Evidence repo, the link the body uses, and the name it is shown under. */
function shotTarget(repo: string, project: string, ticket: string, attempt: number, file: string): Shot {
  const name = safePath(file);
  const path = `${safePath(project)}/${safePath(ticket)}/attempt-${attempt}/${name}`;
  return { file, name, path, url: `https://github.com/${repo}/blob/main/${path}?raw=true` };
}

/** Pair listed branch screenshots with the base run's screenshots in before.json; undefined when no before.json exists. */
function pairsFor(evidence: string, afters: Shot[], shotOf: (file: string) => Shot): Pairs | string | undefined {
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

/** Build the Evidence plan (listed shots, pairs, and collision-free upload list), or an error string. */
export function prepareEvidence(shots: string[], evidenceRepo: string, project: string, ticket: string, attempt: number, evidence: string): EvidencePlan | string {
  const shotOf = (file: string): Shot => shotTarget(evidenceRepo, project, ticket, attempt, file);
  const listed = shots.slice(0, MAX_SHOTS).map(shotOf);
  const pairs = listed.length > 0 ? pairsFor(evidence, listed, shotOf) : undefined;
  if (typeof pairs === "string") return pairs;
  const byFile = new Map<string, Shot>();
  for (const s of [...listed, ...(pairs?.rows.flatMap((r) => (r.before === undefined ? [] : [r.before])) ?? [])]) byFile.set(s.file, s);
  const uploads = [...byFile.values()];
  const firstAt = new Map<string, number>();
  for (const [i, s] of uploads.entries()) {
    const first = firstAt.get(s.path);
    if (first !== undefined) return `screenshots #${first} and #${i + 1} would both upload to the same Evidence path; nothing pushed, nothing uploaded`;
    firstAt.set(s.path, i + 1);
  }
  return { listed, moreScreenshots: shots.length - listed.length, pairs, uploads };
}

/** Record one path about to be uploaded in `state/runs/<ticket>/delivered.json`, then upload it with `gh api`. */
export async function uploadEvidence(ticket: string, repo: string, evidence: string, uploads: Shot[]): Promise<string | undefined> {
  for (const shot of uploads) {
    recordUpload(ticket, repo, shot.path);
    const body = JSON.stringify({ message: `Evidence for ${ticket}`, content: readFileSync(join(evidence, shot.file)).toString("base64") });
    const r = await exec("gh", ["api", "--method", "PUT", `repos/${repo}/contents/${shot.path}`, "--input", "-"], tmpdir(), { ...process.env, GH_PROMPT_DISABLED: "1" }, { timeoutMs: UPLOAD_TIMEOUT_MS, input: body });
    if (r.status !== 0 || r.error !== undefined) {
      const out = r.output || howItEnded(r);
      return `uploading a screenshot failed: ${tailOrWithheld(out, reasonTail(out))}`;
    }
  }
  return undefined;
}

function recordUpload(ticket: string, repo: string, path: string): void {
  const file = join(stateDir(), "runs", ticket, "delivered.json");
  let paths: string[] = [];
  try {
    const old = existsSync(file) ? asObject(readJson(file)) : undefined;
    if (old?.repo === repo && Array.isArray(old.paths)) paths = old.paths.filter((p): p is string => typeof p === "string");
  } catch {
    paths = [];
  }
  if (!paths.includes(path)) writeRunFile(ticket, "delivered.json", JSON.stringify({ repo, paths: [...paths, path] }));
}
