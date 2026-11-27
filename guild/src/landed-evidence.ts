/**
 * Evidence clean-up (day-4 ticket 11): screenshots delivered to the private Evidence repo (delivery.ts records them in
 * state/runs/<ticket>/delivered.json as `{repo, paths}`) are deleted with `gh api` (the contents API: a GET for the file's sha, then a
 * DELETE with it) once the Ticket landed more than 30 days ago (its outcome line's mergedAt). `guild today` runs this after the Landed
 * pass. A path deleted leaves the record; the record is emptied when all are gone, so each file is deleted once. A failed delete
 * leaves the rest for the next `guild today` and says so in one line. Younger Evidence is left alone.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { asObject, readJson } from "./json.ts";
import { writeRunFile } from "./runner-state.ts";
import { stateDir } from "./state.ts";

/** Evidence is kept this long after the Ticket landed: 30 days. */
export const KEEP_DAYS = 30;
const API_TIMEOUT_MS = 30_000;

/** What delivery recorded for one Ticket: the Evidence repo and the paths still in it. */
type Delivered = { repo: string; paths: string[] };

/** The Tickets that landed, with the time each was merged, from the outcome log (the last line per Ticket wins). */
function landedTickets(): Map<string, string> {
  const file = join(stateDir(), "outcomes.jsonl");
  const landed = new Map<string, string>();
  if (!existsSync(file)) return landed;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.includes('"landed"')) continue;
    try {
      const o = asObject(JSON.parse(line) as unknown);
      if (o?.state === "landed" && typeof o.ticket === "string" && typeof o.mergedAt === "string") landed.set(o.ticket, o.mergedAt);
    } catch {
      continue;
    }
  }
  return landed;
}

/** One Ticket's delivered record, or undefined when there is none (or it is not the shape delivery writes). */
function deliveredOf(ticket: string): Delivered | undefined {
  const file = join(stateDir(), "runs", ticket, "delivered.json");
  if (!existsSync(file)) return undefined;
  try {
    const o = asObject(readJson(file));
    const { repo, paths } = o ?? {};
    if (typeof repo !== "string" || !/^[\w.-]+\/[\w.-]+$/.test(repo) || !Array.isArray(paths)) return undefined;
    return { repo, paths: paths.filter((p): p is string => typeof p === "string" && /^[\w./-]+$/.test(p) && !p.split("/").includes("..")) };
  } catch {
    return undefined;
  }
}

/** Run gh api with these arguments (and `input` on stdin); its output or why it failed. */
function api(args: string[], input?: string): { ok: boolean; output: string } {
  const r = spawnSync("gh", ["api", ...args], { cwd: tmpdir(), encoding: "utf8", input, timeout: API_TIMEOUT_MS, killSignal: "SIGKILL", env: { ...process.env, GH_PROMPT_DISABLED: "1" } });
  return { ok: r.status === 0 && r.error === undefined, output: (r.stderr + r.stdout).trim().split("\n").pop() ?? "" };
}

/** Delete one file of the Evidence repo (already-gone counts as deleted); the reason it failed, or undefined. */
function deleteFile(repo: string, path: string, ticket: string): string | undefined {
  const url = `repos/${repo}/contents/${path}`;
  const sha = api([url, "--jq", ".sha"]);
  if (!sha.ok) return /not found|404/i.test(sha.output) ? undefined : sha.output;
  const gone = api(["--method", "DELETE", url, "--input", "-"], JSON.stringify({ message: `Evidence of ${ticket} removed, 30 days after it landed`, sha: sha.output }));
  return gone.ok ? undefined : gone.output;
}

/** Delete the Evidence of every Ticket that landed more than KEEP_DAYS ago; the lines `guild today` shows. */
export function cleanEvidence(now = Date.now()): string[] {
  const lines: string[] = [];
  for (const [ticket, mergedAt] of landedTickets()) {
    const at = Date.parse(mergedAt);
    if (Number.isNaN(at) || now - at <= KEEP_DAYS * 86_400_000) continue;
    const delivered = deliveredOf(ticket);
    if (delivered === undefined || delivered.paths.length === 0) continue;
    const left: string[] = [];
    let failure: string | undefined;
    for (const path of delivered.paths) {
      const failed = failure === undefined ? deleteFile(delivered.repo, path, ticket) : "skipped";
      if (failed === undefined) continue;
      failure ??= failed;
      left.push(path);
    }
    try {
      writeRunFile(ticket, "delivered.json", JSON.stringify({ repo: delivered.repo, paths: left }));
    } catch {
      lines.push(`could not update the Evidence record of ${ticket}`);
    }
    lines.push(failure === undefined ? `Evidence of ${ticket} deleted (landed over ${KEEP_DAYS} days ago)` : `Evidence of ${ticket} not fully deleted, left for next time (${failure.slice(0, 100)})`);
  }
  return lines;
}
