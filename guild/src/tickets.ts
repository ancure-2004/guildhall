/**
 * Tickets in the Backlog: `guild ticket add <file>` queues one (its header checked), and
 * the Runner's Ticket states: queued, in flight, held, blocked (BLOCKED_HOLD).
 * Only `guild` changes a Ticket's state; the Gate and the Runner decide each one.
 */
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import type { Command } from "./cli.ts";
import { BacklogError, guarded, listItems, tasksAxi, BLOCKED_HOLD, PASSED_HOLD, READY_HOLD, type Item } from "./backlog.ts";
import { HOME_ROOT } from "./home-root.ts";
import { stateDir } from "./state.ts";
import { readyParent } from "./follow-up.ts";
import { checkTicketFile } from "./ticket.ts";
import { closeTicket } from "./ticket-close.ts";

export function queuedTickets(): Item[] {
  return listItems().filter((it) => it.kind === "ticket" && it.state === "queued");
}

/** The Tickets in flight, in Backlog order (a Runner that stopped leaves them here). */
export function inFlightTickets(): Item[] {
  return listItems().filter((it) => it.kind === "ticket" && it.state === "in_flight");
}
/** Mark a Ticket in flight. */
export function startTicket(id: string): void {
  tasksAxi(["start", id]);
}

/**
 * Hold a Ticket: PASSED_HOLD (Gate passed, no PR possible), READY_HOLD (its PR is open) or BLOCKED_HOLD (Blocked, with the reason).
 * tasks-axi refuses parentheses in a reason, so they become square brackets.
 */
export function holdTicket(id: string, kind: typeof PASSED_HOLD | typeof BLOCKED_HOLD | typeof READY_HOLD, reason: string): void {
  tasksAxi(["hold", id, "--kind", kind, "--reason", reason.replace(/\(/g, "[").replace(/\)/g, "]")]);
}

const TICKET_USAGE = "ticket add <file> | ticket close <id> --note <why>";

/** Where a Ticket's Backlog entry points (its body): the file's path relative to the Home when inside it, else absolute. */
function ticketFileRef(path: string): string {
  const rel = relative(HOME_ROOT, path);
  return rel.startsWith("..") || isAbsolute(rel) ? path : rel;
}

/** `guild ticket add <file>`: check the Ticket file, then add its Backlog entry, queued. */
function addTicket(args: string[]): number {
  const usage = `usage: guild ticket add <file>`;
  const refuse = (reason: string) => {
    console.error(`guild ticket add: ${reason}`);
    return 1;
  };
  if (args.length === 0) return refuse(`which file? give the Ticket file\n${usage}`);
  if (args.length > 1) return refuse(`unexpected argument: ${args[1]}\n${usage}`);

  const path = resolve(args[0]);
  const header = checkTicketFile(path, join(stateDir(), "tickets"));
  if (typeof header === "string") return refuse(header);
  const parent = header.continues === undefined ? undefined : readyParent(header);
  if (parent !== undefined && "problem" in parent) return refuse(parent.problem);

  const id = basename(path, ".md");
  const body = ticketFileRef(path);
  try {
    const existing = listItems().find((it) => it.id === id || it.body === body);
    if (existing) return refuse(`already added as Ticket ${existing.id}: ${body}`);
    tasksAxi(["add", id, header.title, "--kind", "ticket", "--repo", header.project, "--body", body]);
  } catch (e) {
    if (e instanceof BacklogError) return refuse(e.message);
    throw e;
  }
  console.log(`Added Ticket ${id} for ${header.project} (queued).`);
  return 0;
}

function ticket(args: string[]): number {
  if (args[0] === "add") return addTicket(args.slice(1));
  if (args[0] === "close") return closeTicket(args.slice(1));
  console.error(`guild ticket: usage: guild ${TICKET_USAGE}`);
  return 1;
}

export const ticketCommand: Command = {
  name: "ticket",
  usage: TICKET_USAGE,
  summary: "Queue a Ticket from its file in state/tickets/<project>/; or close one",
  run: guarded(ticket),
};
