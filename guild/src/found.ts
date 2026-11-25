/**
 * FOUND items (ADR 0005; day-3 ticket 09): after each Attempt's Worker exits, the Runner reads that Attempt's
 * worker.log for its last `FOUND (not fixed)` heading and the list items under it, and files each item as a
 * Request for the Ticket's Project, naming the Ticket that found it (saveRequest in requests.ts). An `[urgent]`
 * item notifies the Master at once; a run's counts go into one end-of-run notification (notifyRunEnd). Filing
 * failures are printed as one line and never stop the Ticket. An item is handled once per Ticket, however many
 * Attempts repeat it.
 */
import { existsSync, readFileSync } from "node:fs";
import { errorMessage } from "./errors.ts";
import { listItems } from "./backlog.ts";
import { notify } from "./notify.ts";
import { saveRequest } from "./requests.ts";

/** One FOUND item: its text without the `[urgent]` tag, and whether it carried the tag. */
export type FoundItem = { text: string; urgent: boolean };

/** What one `guild run` counts for its end-of-run notification. `found` and `urgent` count distinct items per Ticket. */
export type RunTally = { worked: number; held: number; blocked: number; found: number; urgent: number };

/** Where one Ticket's FOUND items are tracked across its Attempts: items already handled, and the run's tally. */
export type FoundContext = { ticket: string; project: string; handled: Set<string>; tally: RunTally };

/** The heading of a FOUND section: the line holds only the heading (leading #s or **, a trailing colon or ** allowed). */
const HEADING = /^[#*\s]*FOUND \(not fixed\)[*\s:]*$/;

/** A top-level list item: a line starting `- ` or `* `. */
const BULLET = /^[-*] (.*)$/;

/** The `[urgent]` tag that opens an item. */
const URGENT = /^\[urgent\]\s*/i;

/** Items that say there is nothing to report are not problems. */
const NOTHING = /^(none|nothing)\.?$/i;

/** A fresh tally for one `guild run`. */
export function newTally(): RunTally {
  return { worked: 0, held: 0, blocked: 0, found: 0, urgent: 0 };
}

/** The FOUND items of one Attempt's log: the list under its last FOUND heading, or none when there is no such heading. */
export function parseFound(log: string): FoundItem[] {
  const lines = log.split("\n").map((l) => l.replace(/\r$/, ""));
  let start = -1;
  lines.forEach((line, i) => {
    if (HEADING.test(line)) start = i;
  });
  if (start === -1) return [];
  const items: string[][] = [];
  for (const line of lines.slice(start + 1)) {
    const bullet = BULLET.exec(line);
    if (bullet) {
      items.push([bullet[1]]);
    } else if (line.trim() === "") {
      if (items.length > 0) break;
    } else if (/^\s/.test(line) && items.length > 0) {
      items[items.length - 1].push(line.trim());
    } else {
      break;
    }
  }
  const found: FoundItem[] = [];
  for (const parts of items) {
    const whole = parts.join(" ").trim();
    const urgent = URGENT.test(whole);
    const text = whole.replace(URGENT, "").trim();
    if (text !== "" && !NOTHING.test(text)) found.push({ text, urgent });
  }
  return found;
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
 * Read one Attempt's worker.log and handle each FOUND item it names that the Ticket has not handled yet: an
 * urgent one notifies now, then it is filed as a Request unless an active one has the same text. `say` prints
 * each filed item as a Ticket line.
 */
export function fileFound(ctx: FoundContext, logFile: string, say: (line: string) => void): void {
  if (!existsSync(logFile)) return;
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
    const text = `${item.text} (found by Ticket ${ctx.ticket})`;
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
export function countEnd(tally: RunTally, state: "held" | "blocked"): void {
  tally.worked++;
  if (state === "held") tally.held++;
  else tally.blocked++;
}

/** The end-of-run notification, once, when at least one Ticket was worked; nothing otherwise. */
export function notifyRunEnd(tally: RunTally): void {
  if (tally.worked === 0) return;
  const problems = `${tally.found} ${tally.found === 1 ? "problem" : "problems"} found (${tally.urgent} urgent)`;
  notify("Guildhall: run finished", `${tally.held} held, ${tally.blocked} Blocked, ${problems}`);
}
