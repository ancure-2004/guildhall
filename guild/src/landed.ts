/**
 * Landed (day-4 ticket 11; GLOSSARY): `guild today` asks GitHub, once per distinct PR, for the state of each Ready Ticket's PR
 * (`gh pr view <url> --json state,mergedAt`, a short timeout, the Home's own login, no tokens spent). Merged: the Ticket is marked
 * done in the Backlog (a Landed Ticket is not active, so `guild today` stops listing it; its note says `Landed: <PR>`) and one line
 * `{state: "landed", pr, mergedAt}` is appended to state/outcomes.jsonl, which is also where the Evidence clean-up
 * (landed-evidence.ts) finds the day it landed. Closed without merging: shown under the Ticket, nothing changed. GitHub
 * unreachable or failing: nothing changed, the first failure stops the asking, and one line says so. Nothing here merges anything.
 */
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { errorMessage } from "./errors.ts";
import { tasksAxi, type Item } from "./backlog.ts";
import { asObject } from "./json.ts";
import { appendOutcome } from "./runner-state.ts";

/** How long one `gh pr view` may take: 15 seconds. */
const VIEW_TIMEOUT_MS = 15_000;

/** What the pass found: lines for the top of `guild today`, a note to show under a Ticket, and whether the Backlog changed. */
export type LandedReport = { lines: string[]; notes: Map<string, string>; changed: boolean };

/** One PR's state as GitHub says it: open, merged (with its time), closed (not merged), or why it could not be read. */
type PrState = { state: "open" | "closed" } | { state: "merged"; mergedAt: string } | { state: "unreachable"; why: string };

/** A Ready Ticket's PR link, from its Backlog note `Ready: <link>`; undefined when there is none or it is not an https link. */
export function prOf(item: Item): string | undefined {
  const link = /\bhttps:\/\/\S+/.exec(item.reason)?.[0];
  return link;
}

/** Ask GitHub about one PR. */
function viewPr(url: string): PrState {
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

/** Mark one Ticket Landed: done in the Backlog, then its outcome line. Returns why that failed, or undefined. */
function land(item: Item, pr: string, mergedAt: string): string | undefined {
  try {
    tasksAxi(["done", item.id, "--note", `Landed: ${pr}`]);
  } catch (err) {
    return errorMessage(err);
  }
  try {
    appendOutcome({ at: new Date().toISOString(), ticket: item.id, project: item.project, state: "landed", pr, mergedAt });
  } catch (err) {
    return `the outcome line could not be written: ${errorMessage(err)}`;
  }
  return undefined;
}

/** The Landed pass over the Backlog's items: see the file's header. With no Ready Ticket there is no gh call. */
export function landedPass(items: Item[]): LandedReport {
  const report: LandedReport = { lines: [], notes: new Map(), changed: false };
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
      if (failed === undefined) report.changed = true;
      else report.lines.push(`could not mark ${it.id} Landed: ${failed}`);
    }
  }
  return report;
}
