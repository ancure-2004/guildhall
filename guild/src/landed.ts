/**
 * Landed (day-4 ticket 11; GLOSSARY): `guild today` asks GitHub, once per distinct PR, for the state of each Ready Ticket's PR
 * (`gh pr view <url> --json state,mergedAt`, a short timeout, the Home's own login, no tokens spent). Merged: the Ticket is marked
 * done in the Backlog (a Landed Ticket is not active, so `guild today` stops listing it; its note says `Landed: <PR>`) and one line
 * `{state: "landed", pr, mergedAt}` is appended to state/outcomes.jsonl, which is also where the Evidence clean-up
 * (landed-evidence.ts) finds the day it landed. Closed without merging: shown under the Ticket, nothing changed. GitHub
 * unreachable or failing: nothing changed, the first failure stops the asking, and one line says so. Nothing here merges anything.
 * After checking Ready Tickets, any active Parent Ticket whose children are all done (and not missing/unadded) has its GitHub
 * Issue closed (delivery/issue.ts) and is marked done in the Backlog; if closing the Issue fails, it stays open to retry next time.
 */
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { prOf, tasksAxi, type Item } from "./backlog.ts";
import { projectsDir } from "./copies.ts";
import { closeIssue } from "./delivery/issue.ts";
import { errorMessage } from "./errors.ts";
import { HOME_ROOT } from "./home-root.ts";
import { asObject } from "./json.ts";
import { readOutcomes } from "./outcomes-read.ts";
import { appendOutcome } from "./runner/state.ts";
import { readTicket } from "./ticket.ts";

/** How long one `gh pr view` may take: 15 seconds. */
const VIEW_TIMEOUT_MS = 15_000;

/** What the pass found: lines for the top of `guild today`, a note to show under a Ticket, and whether the Backlog changed. */
export type LandedReport = { lines: string[]; notes: Map<string, string>; changed: boolean };

/** One PR's state as GitHub says it: open, merged (with its time), closed (not merged), or why it could not be read. */
export type PrState = { state: "open" | "closed" } | { state: "merged"; mergedAt: string } | { state: "unreachable"; why: string };

/** Ask GitHub about one PR (`gh pr view <url> --json state,mergedAt`). */
export function viewPr(url: string): PrState {
  const r = spawnSync("gh", ["pr", "view", url, "--json", "state,mergedAt"], { cwd: tmpdir(), encoding: "utf8", timeout: VIEW_TIMEOUT_MS, killSignal: "SIGKILL", env: { ...process.env, GH_PROMPT_DISABLED: "1" } });
  if (r.error !== undefined || r.status !== 0) return { state: "unreachable", why: r.error?.message ?? (r.stderr.trim().split("\n").pop() ?? "") };
  let data: Record<string, unknown> | undefined;
  try {
    data = asObject(JSON.parse(r.stdout) as unknown);
  } catch {
    return { state: "unreachable", why: "gh printed no JSON" };
  }
  const state = data?.state;
  if (state === "MERGED") return typeof data?.mergedAt === "string" ? { state: "merged", mergedAt: data.mergedAt } : { state: "unreachable", why: "a merged PR with no time" };
  if (state === "OPEN" || state === "CLOSED") return { state: state === "OPEN" ? "open" : "closed" };
  return { state: "unreachable", why: "an unknown PR state" };
}

/** Mark one Ticket Landed: its outcome line first, then done in the Backlog (so a failed line never leaves a done Ticket with none). Returns why that failed, or undefined. */
function land(item: Item, pr: string, mergedAt: string): string | undefined {
  try {
    appendOutcome({ at: new Date().toISOString(), ticket: item.id, project: item.project, state: "landed", pr, mergedAt });
  } catch (err) {
    return `the outcome line could not be written: ${errorMessage(err)}`;
  }
  try {
    tasksAxi(["done", item.id, "--note", `Landed: ${pr}`]);
  } catch (err) {
    return errorMessage(err);
  }
  return undefined;
}

/**
 * Auto-close any active Parent Ticket whose listed children are all done (not active and present either as done in `items`,
 * landed in this pass, or landed in state/outcomes.jsonl). Closes its GitHub Issue first when it has one; if that fails,
 * leaves the Parent Ticket open so the next pass retries.
 */
async function closeFinishedParents(items: Item[], landedIds: Set<string>, report: LandedReport): Promise<void> {
  const activeIds = new Set(items.filter((it) => it.kind === "ticket" && it.state !== "done" && !landedIds.has(it.id)).map((it) => it.id));
  const doneIds = new Set(items.filter((it) => it.kind === "ticket" && (it.state === "done" || landedIds.has(it.id))).map((it) => it.id));
  for (const o of readOutcomes()) {
    if (o.state === "landed" && typeof o.ticket === "string") doneIds.add(o.ticket);
  }
  for (const it of items) {
    if (it.kind !== "ticket" || it.state !== "held" || it.body.trim() === "") continue;
    const header = readTicket(resolve(HOME_ROOT, it.body));
    if (typeof header === "string" || header.kind !== "parent" || !header.children || header.children.length === 0) continue;
    if (!header.children.every((cid) => !activeIds.has(cid) && doneIds.has(cid))) continue;
    const closed = await closeIssue(join(projectsDir(), it.project), it.id);
    if ("error" in closed) {
      report.lines.push(`could not close Parent Ticket ${it.id} Issue: ${closed.error}`);
      continue;
    }
    try {
      tasksAxi(["done", it.id, "--note", "All child Tickets landed"]);
      report.changed = true;
      report.lines.push(`${it.id}: Parent Ticket closed (all ${header.children.length} children landed)`);
    } catch (err) {
      report.lines.push(`could not close Parent Ticket ${it.id}: ${errorMessage(err)}`);
    }
  }
}

/** The Landed pass over the Backlog's items: see the file's header. With no Ready Ticket there is no gh pr view call. */
export async function landedPass(items: Item[]): Promise<LandedReport> {
  const report: LandedReport = { lines: [], notes: new Map(), changed: false };
  const landedIds = new Set<string>();
  const ready = items.filter((it) => it.kind === "ticket" && it.state === "ready").map((it) => ({ it, pr: prOf(it) })).filter((r): r is { it: Item; pr: string } => r.pr !== undefined);
  for (const pr of new Set(ready.map((r) => r.pr))) {
    const seen = viewPr(pr);
    if (seen.state === "unreachable") {
      report.lines.push(`GitHub could not be reached, so Ready Tickets were not checked (${seen.why.slice(0, 100) || "no reason given"})`);
      break;
    }
    for (const { it } of ready.filter((r) => r.pr === pr)) {
      if (seen.state === "closed") report.notes.set(it.id, "PR closed without merging");
      if (seen.state !== "merged") continue;
      const failed = land(it, pr, seen.mergedAt);
      if (failed === undefined) {
        report.changed = true;
        landedIds.add(it.id);
      } else {
        report.lines.push(`could not mark ${it.id} Landed: ${failed}`);
      }
    }
  }
  await closeFinishedParents(items, landedIds, report);
  return report;
}
