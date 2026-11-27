/**
 * Screenshots in a PR (day-4 ticket 10): the image files the Verifier left in the passing Attempt's Evidence folder are uploaded
 * to the private Evidence repo named in the Home's private `<state>/delivery.json` (`{"evidenceRepo": "owner/name"}`) with
 * `gh api` (the contents API), and the PR body links them; the base run's `before/` folder goes up too (ticket 12, part B). None is committed to the Project. The folder is written by boxed code,
 * so it is read without following a link: only regular image files of a sane size count.
 */
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { errorMessage } from "./errors.ts";
import { asObject, readJson } from "./json.ts";
import { exec, howItEnded } from "./runner-steps.ts";
import { safeTail } from "./delivery-git.ts";
import { writeRunFile } from "./runner-state.ts";
import { stateDir } from "./state.ts";

/** How long one screenshot upload may take: 2 minutes. */
const UPLOAD_TIMEOUT_MS = 120_000;

/** Whether a file's first bytes are the image kind its extension says (PNG, JPEG, GIF or WebP): a text file named .png is not a screenshot. */
function hasMagic(head: Buffer, name: string): boolean {
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  if (ext === "png") return head.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
  if (ext === "jpg" || ext === "jpeg") return head.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"));
  if (ext === "gif") return /^GIF8[79]a$/.test(head.subarray(0, 6).toString("latin1"));
  if (ext === "webp") return head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP";
  return false;
}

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

/** The before run's folder in an Attempt's Evidence (gate-before.ts, ticket 12): its screenshots are the base's, never uploaded as the branch's. */
const BEFORE_FOLDER = "before";

/** The screenshots under `dir` (relative paths, sorted): regular image files whose first bytes match their extension, never following a link; the Verifier's own folders are walked, except the before run's. */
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
      if (n.isDirectory()) { if (path !== BEFORE_FOLDER) walk(path); }
      else if (n.isFile() && IMAGE.test(n.name) && lstatSync(join(dir, path)).size <= MAX_SHOT_BYTES && hasMagic(readFileSync(join(dir, path)).subarray(0, 12), n.name)) found.push(path);
    }
  };
  walk("");
  return found.sort();
}

/** A path in the Evidence repo made of safe characters only. */
function safePath(path: string): string {
  return path.replace(/[^A-Za-z0-9._/-]/g, "_").split("/").filter((p) => p !== "" && p !== "." && p !== "..").join("/");
}

/** One screenshot to upload: its path in the attempt's Evidence folder (`file`), where it goes in the Evidence repo and the link the body uses. */
export type Shot = { file: string; name: string; path: string; url: string };

/** Where one screenshot lives in the Evidence repo, the link the body uses, and the name it is shown under (characters other than letters, digits and . _ - / are replaced). */
export function shotTarget(repo: string, project: string, ticket: string, attempt: number, file: string): Omit<Shot, "file"> {
  const name = safePath(file);
  const path = `${safePath(project)}/${safePath(ticket)}/attempt-${attempt}/${name}`;
  return { name, path, url: `https://github.com/${repo}/blob/main/${path}?raw=true` };
}

/** Upload one screenshot with `gh api` (the file as base64 on stdin); the reason it failed, or undefined. */
export async function uploadShot(repo: string, path: string, file: string, ticket: string): Promise<string | undefined> {
  const body = JSON.stringify({ message: `Evidence for ${ticket}`, content: readFileSync(file).toString("base64") });
  const r = await exec("gh", ["api", "--method", "PUT", `repos/${repo}/contents/${path}`, "--input", "-"], tmpdir(), { ...process.env, GH_PROMPT_DISABLED: "1" }, { timeoutMs: UPLOAD_TIMEOUT_MS, input: body });
  return r.status === 0 && r.error === undefined ? undefined : `uploading a screenshot failed: ${safeTail(r.output || howItEnded(r))}`;
}

/** Record one path about to be uploaded for a Ticket in `state/runs/<ticket>/delivered.json` (the repo and every path, merged with what is already there), BEFORE the upload, so a file whose upload timed out but landed is still cleaned up (landed-evidence.ts) 30 days after the Ticket lands. */
export function recordUploads(ticket: string, repo: string, path: string): void {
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
