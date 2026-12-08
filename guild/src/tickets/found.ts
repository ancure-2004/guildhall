/**
 * FOUND items (ADR 0005; day-3 tickets 09 and 10): after each Worker's exit (whatever the end, but not an
 * interrupt), the Runner reads that Attempt's worker.log for its last `FOUND (not fixed)` heading and the items
 * under it, and files each as a Request for the Ticket's Project, naming the Ticket that found it (saveRequest in
 * requests.ts). Items are list lines (`- `, `* `, `+ `, `1.`, `1)`) or plain lines; an `[urgent]` tag (possibly
 * inside `**` or `_`) notifies the Master at once; the run's counts go into one end-of-run notification
 * (notifyRunEnd). Filing failures are printed as one line and never stop the Ticket. An item is handled once per
 * Ticket: only the last Attempt's list is filed (its Worker's worker.log, recorded as `lastLog`), once at the end of
 * the Ticket, so an earlier Attempt's items and urgent tags never reach the Master. The whole worker.log is read:
 * the Adapter does not yet mark the final message apart, so the last heading in the log wins.
 */
import { existsSync, readFileSync } from "node:fs";
import { errorMessage } from "../config/errors.ts";
import { listItems } from "./backlog.ts";
import { notify } from "../config/notify.ts";
import { saveRequest } from "./requests.ts";

/** One FOUND item: its text without the `[urgent]` tag, and whether it carried the tag. */
export type FoundItem = { text: string; urgent: boolean };

/** What one `guild run` counts for its end-of-run notification. `found` and `urgent` count distinct items per Ticket. */
export type RunTally = { worked: number; ready: number; held: number; blocked: number; found: number; urgent: number };

/**
 * Where one Ticket's FOUND items are tracked: items already handled, the run's tally, and `lastLog`, the worker.log of
 * the last Attempt whose Worker was not interrupted (undefined when none was, or the last one was interrupted).
 */
export type FoundContext = { ticket: string; project: string; handled: Set<string>; tally: RunTally; lastLog?: string };

/** The heading of a FOUND section: the line holds only the heading (leading #s or **, a trailing colon or ** allowed). */
const HEADING = /^[#*\s]*FOUND \(not fixed\)[*\s:]*$/;

/** A list item: `- `, `* ` or `+ `, or `1.` / `1)`, at the start of a line; group 1 is the text. */
const LIST = /^(?:[-*+]|\d+[.)])\s+(.*)$/;

/** A code fence line, which opens or closes a block whose lines are never items. */
const FENCE = /^\s*```/;

/** A line indented under an item: it continues that item. */
const INDENTED = /^\s+\S/;

/** The `[urgent]` tag that opens an item, optionally inside one pair of emphasis markers (`**[urgent]**`, `_[urgent]_`). */
const URGENT = /^(?:\*\*|__|\*|_)?\[urgent\](?:\*\*|__|\*|_)?\s*/i;

/** Emphasis markers that wrap a whole item (`**text**`, `_text_`): group 1 is the marker, group 2 the text. */
const WRAPPED = /^(\*\*|__|\*|_)(.+)\1$/;

/** Items that say there is nothing to report are not problems. */
const NOTHING = /^(none|nothing|n\/a)\.?$/i;

/** A fresh tally for one `guild run`. */
export function newTally(): RunTally {
  return { worked: 0, ready: 0, held: 0, blocked: 0, found: 0, urgent: 0 };
}

/** The text inside the emphasis markers that wrap all of `text` (the inside holding no such marker), or `text` itself. */
function unwrap(text: string): string {
  const m = WRAPPED.exec(text);
  return m && !m[2].includes(m[1]) ? m[2] : text;
}

/**
 * The FOUND items of one Attempt's log: the items under its last FOUND heading, or none when there is no such
 * heading. The section runs from the heading to the first heading, to a line ending with `:` that is not an item,
 * or to a blank line followed by prose. Code fences are skipped, and an indented line continues the item above it.
 */
export function parseFound(log: string): FoundItem[] {
  const lines = log.split("\n").map((l) => l.replace(/\r$/, ""));
  let start = -1;
  lines.forEach((line, i) => {
    if (HEADING.test(line)) start = i;
  });
  if (start === -1) return [];
  const items: string[][] = [];
  let blank = false;
  let fenced = false;
  for (const line of lines.slice(start + 1)) {
    if (FENCE.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    if (line.trim() === "") {
      blank = true;
      continue;
    }
    if (line.startsWith("#")) break;
    const list = LIST.exec(line);
    if (list) {
      items.push([list[1].trim()]);
      blank = false;
    } else if (INDENTED.test(line) && items.length > 0) {
      items[items.length - 1].push(line.trim());
    } else if ((blank && items.length > 0) || line.trimEnd().endsWith(":")) {
      break;
    } else {
      items.push([line.trim()]);
      blank = false;
    }
  }
  const found: FoundItem[] = [];
  for (const parts of items) {
    const whole = unwrap(parts.join(" ").trim());
    const urgent = URGENT.test(whole);
    const text = unwrap(whole.replace(URGENT, "").trim());
    if (text !== "" && !NOTHING.test(text)) found.push({ text, urgent });
  }
  return found;
}

/** The text a found problem is filed under as a Request: the item and the Ticket that found it. */
export function foundRequestText(item: string, ticket: string): string {
  return `${item} (found by Ticket ${ticket})`;
}

/** The Ticket that found a Request's problem, from its text (the end foundRequestText gives); undefined for any other Request. */
export function foundByTicket(text: string): string | undefined {
  return /\(found by Ticket ([\w.-]+)\)$/.exec(text)?.[1];
}

/** The FOUND context of one Ticket, created before its first Attempt. */
export function foundContext(ticket: string, project: string, tally: RunTally): FoundContext {
  return { ticket, project, handled: new Set<string>(), tally };
}

/** Whether an active (not done) Request already has exactly this text. */
function activeRequestWith(text: string): boolean {
  return listItems().some((it) => it.kind === "request" && it.state !== "done" && it.body === text);
}

/**
 * Read the last Attempt's worker.log (ctx.lastLog) and handle each FOUND item it names that the Ticket has not
 * handled yet: an urgent one notifies now, then it is filed as a Request unless an active one has the same text.
 * `say` prints each filed item as a Ticket line. Called once, when the Ticket has ended.
 */
export function fileFound(ctx: FoundContext, say: (line: string) => void): void {
  const logFile = ctx.lastLog;
  if (logFile === undefined || !existsSync(logFile)) return;
  let log: string;
  try {
    log = readFileSync(logFile, "utf8");
  } catch (err) {
    console.error(`${ctx.ticket}: could not read the Worker's log for FOUND items: ${errorMessage(err)}`);
    return;
  }
  for (const item of parseFound(log)) {
    if (ctx.handled.has(item.text)) continue;
    ctx.handled.add(item.text);
    ctx.tally.found++;
    if (item.urgent) {
      ctx.tally.urgent++;
      notify("Guildhall: urgent problem found", `${ctx.ticket}: ${item.text}`);
    }
    const text = foundRequestText(item.text, ctx.ticket);
    try {
      if (activeRequestWith(text)) continue;
      saveRequest(text, ctx.project);
      say(`found: ${item.text}`);
    } catch (err) {
      console.error(`${ctx.ticket}: could not file a found problem (${item.text}): ${errorMessage(err)}`);
    }
  }
}

/** Count one Ticket that ended: held or Blocked, and that it was worked (for the end-of-run notification). */
export function tallyEnd(tally: RunTally, state: "held" | "ready" | "blocked"): void {
  tally.worked++;
  if (state === "ready") tally.ready++;
  else if (state === "held") tally.held++;
  else tally.blocked++;
}

/**
 * The end-of-run notification: one line of counts. Sent when at least one Ticket was worked, or when the run was
 * interrupted (then its body says so); nothing otherwise.
 */
export function notifyRunEnd(tally: RunTally, interruptedRun: boolean): void {
  if (tally.worked === 0 && !interruptedRun) return;
  const problems = `${tally.found} ${tally.found === 1 ? "problem" : "problems"} found (${tally.urgent} urgent)`;
  const prefix = interruptedRun ? "interrupted; " : "";
  notify("Guildhall: run finished", `${prefix}${tally.ready > 0 ? `${tally.ready} ready, ` : ""}${tally.held} held, ${tally.blocked} Blocked, ${problems}`);
}
