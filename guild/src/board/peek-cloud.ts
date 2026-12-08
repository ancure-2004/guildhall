/** `guild peek` for a `where: cloud` Ticket: its latest Attempt's `screen.txt` (the Cloud Adapter rewrites it every minute), printed again whenever it changes while the Ticket runs. It only reads. */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { findItem } from "../tickets/backlog.ts";
import { HOME_ROOT } from "../config/home-root.ts";
import { lastAttempt } from "../tickets/run-attempts.ts";
import { attemptDir } from "../runner/state.ts";
import { readTicket } from "../tickets/ticket.ts";

const POLL_MS = 2000;

/** Whether the Ticket's Ticket file (named by its Backlog entry) says `where: cloud`. */
export function isCloudTicket(ticket: string): boolean {
  const found = findItem(ticket, "ticket");
  if ("problem" in found || found.item.body === "") return false;
  const header = readTicket(resolve(HOME_ROOT, found.item.body));
  return typeof header !== "string" && header.where === "cloud";
}

/** The latest Attempt's screen text, or undefined when there is none. */
function readScreen(ticket: string): string | undefined {
  const attempt = lastAttempt(ticket);
  if (attempt === 0) return undefined;
  try {
    return readFileSync(join(attemptDir(ticket, attempt), "screen.txt"), "utf8");
  } catch {
    return undefined;
  }
}

/** The local time as HH:MM. */
const clock = (): string => new Date().toTimeString().slice(0, 5);

/**
 * Print the screen under a time line, each time its text differs from the last one printed; with `running`
 * checked before each read, so a screen written just before the Ticket ended is still printed. Says so in one
 * line when the Ticket never had a screen.
 */
export async function peekCloud(ticket: string, running: () => boolean): Promise<void> {
  let last: string | undefined;
  for (;;) {
    const live = running();
    const screen = readScreen(ticket);
    if (screen !== undefined && screen !== last) {
      process.stdout.write(`── screen at ${clock()} ──\n${screen.endsWith("\n") ? screen : `${screen}\n`}`);
      last = screen;
    }
    if (!live) break;
    await new Promise((done) => setTimeout(done, POLL_MS));
  }
  if (last === undefined) console.log(`${ticket} has no screen yet`);
}
