/**
 * Screenshots in a PR (day-4 ticket 10): the image files the Verifier left in the passing Attempt's Evidence folder are uploaded
 * to the private Evidence repo named in the Home's private `<state>/delivery.json` (`{"evidenceRepo": "owner/name"}`) with
 * `gh api` (the contents API), and the PR body links them. None is committed to the Project. The folder is written by boxed code,
 * so it is read without following a link: only regular image files of a sane size count.
 */
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { errorMessage } from "./errors.ts";
import { asObject, readJson } from "./json.ts";
import { exec, howItEnded, reasonTail } from "./runner-steps.ts";
import { stateDir } from "./state.ts";

const IMAGE = /\.(png|jpe?g|gif|webp)$/i;
/** The most screenshots one PR links, and the biggest one that is uploaded (10 MB). */
export const MAX_SHOTS = 30;
const MAX_SHOT_BYTES = 10 * 1024 * 1024;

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

/** The image files under `dir` (relative paths, sorted), never following a link; the Verifier's own folders are walked. */
export function screenshotsIn(dir: string): string[] {
  const found: string[] = [];
  const walk = (rel: string): void => {
    let names;
    try {
      names = readdirSync(join(dir, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const n of names) {
      const path = rel === "" ? n.name : `${rel}/${n.name}`;
      if (n.isDirectory()) walk(path);
      else if (n.isFile() && IMAGE.test(n.name) && lstatSync(join(dir, path)).size <= MAX_SHOT_BYTES) found.push(path);
    }
  };
  walk("");
  return found.sort();
}

/** A path in the Evidence repo made of safe characters only. */
function safePath(path: string): string {
  return path.replace(/[^A-Za-z0-9._/-]/g, "_").split("/").filter((p) => p !== "" && p !== "." && p !== "..").join("/");
}

/** Where one screenshot lives in the Evidence repo, the link the body uses, and the name it is shown under (characters other than letters, digits and . _ - / are replaced). */
export function shotTarget(repo: string, project: string, ticket: string, attempt: number, file: string): { name: string; path: string; url: string } {
  const name = safePath(file);
  const path = `${safePath(project)}/${safePath(ticket)}/attempt-${attempt}/${name}`;
  return { name, path, url: `https://github.com/${repo}/blob/main/${path}?raw=true` };
}

/** Upload one screenshot with `gh api` (the file as base64 on stdin); the reason it failed, or undefined. */
export async function uploadShot(repo: string, path: string, file: string, ticket: string): Promise<string | undefined> {
  const body = JSON.stringify({ message: `Evidence for ${ticket}`, content: readFileSync(file).toString("base64") });
  const r = await exec("gh", ["api", "--method", "PUT", `repos/${repo}/contents/${path}`, "--input", "-"], tmpdir(), { ...process.env, GH_PROMPT_DISABLED: "1" }, { timeoutMs: 120_000, input: body });
  return r.status === 0 && r.error === undefined ? undefined : `uploading a screenshot failed: ${reasonTail(r.output || howItEnded(r))}`;
}
