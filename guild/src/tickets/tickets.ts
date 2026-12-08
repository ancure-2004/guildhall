/**
 * Tickets in the Backlog: `guild ticket add <file>` queues one (its header checked; for a Project with an `origin`, its Issue is
 * written first, delivery/issue.ts), and
 * the Runner's Ticket states: queued, in flight, held, blocked (BLOCKED_HOLD).
 * Only `guild` changes a Ticket's state; the Gate and the Runner decide each one.
 */
import { readFileSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import type { Command } from "../cli.ts";
import { BacklogError, guarded, listItems, tasksAxi, BLOCKED_HOLD, PASSED_HOLD, READY_HOLD, type Item } from "./backlog.ts";
import { HOME_ROOT } from "../config/home-root.ts";
import { stateDir } from "../config/state.ts";
import { readyParent } from "./follow-up.ts";
import { issueFor, privateProblem } from "./issue-body.ts";
import { readOutcomes } from "../board/outcomes-read.ts";
import { checkTicketFile, readTicket } from "./ticket.ts";
import { checkWorkerTicket } from "./ticket-checks.ts";
import { fetchOrigin } from "../runner/steps.ts";
import { closeTicket } from "./ticket-close.ts";
import { retryTicket } from "./ticket-retry.ts";
import { createIssue, issueNumber, linkSubIssue } from "../delivery/issue.ts";
import { projectsDir } from "./copies.ts";
import { projectTicketsMode } from "../project/project-card.ts";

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

const TICKET_USAGE = "ticket add <file> | ticket issue <file> | ticket close <id> --note <why> | ticket retry <id>";

/** Where a Ticket's Backlog entry points (its body): the file's path relative to the Home when inside it, else absolute. */
function ticketFileRef(path: string): string {
  const rel = relative(HOME_ROOT, path);
  return rel.startsWith("..") || isAbsolute(rel) ? path : rel;
}

/** `guild ticket issue <file>`: check the Ticket file, check private words, then print the GitHub Issue. */
function printTicketIssue(args: string[]): number {
  const usage = "usage: guild ticket issue <file>";
  const refuse = (reason: string) => {
    console.error(`guild ticket issue: ${reason}`);
    return 1;
  };
  if (args.length === 0) return refuse(`which file? give the Ticket file\n${usage}`);
  if (args.length > 1) return refuse(`unexpected argument: ${args[1]}\n${usage}`);

  const path = resolve(args[0]);
  const header = checkTicketFile(path, join(stateDir(), "tickets"));
  if (typeof header === "string") return refuse(header);
  const ticketsMode = projectTicketsMode(header.project);
  if (typeof ticketsMode === "object" && "error" in ticketsMode) return refuse(ticketsMode.error);
  if (ticketsMode === "local" && header.where === "cloud") {
    return refuse("Cloud Workers require tickets: github (Project Card has tickets: local)");
  }

  const issue = issueFor(path);
  const problem = privateProblem(issue);
  if (problem !== undefined) return refuse(problem);
  console.log(`${issue.title}\n\n${issue.body}`);
  return 0;
}

/** `guild ticket add <file>`: check the Ticket file, write its Issue (a Project with an `origin`), then add its Backlog entry, queued. */
async function addTicket(args: string[]): Promise<number> {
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
  const ticketsMode = projectTicketsMode(header.project);
  if (typeof ticketsMode === "object" && "error" in ticketsMode) return refuse(ticketsMode.error);
  if (ticketsMode === "local" && header.where === "cloud") {
    return refuse("Cloud Workers require tickets: github (Project Card has tickets: local)");
  }
  const parent = header.continues === undefined ? undefined : readyParent(header);
  if (parent !== undefined && "problem" in parent) return refuse(parent.problem);

  if (header.parent !== undefined) {
    const parentId = header.parent;
    let parentItem: Item | undefined;
    try {
      parentItem = listItems().find((it) => it.id === parentId && it.kind === "ticket");
    } catch (e) {
      if (e instanceof BacklogError) return refuse(e.message);
      throw e;
    }
    if (parentItem === undefined) return refuse(`parent: ${parentId} is not a Ticket in the Backlog`);
    const parentFile = resolve(HOME_ROOT, parentItem.body);
    const parentHeader = readTicket(parentFile);
    if (typeof parentHeader === "string" || parentHeader.kind !== "parent") {
      return refuse(`parent: ${parentId} is not a Parent Ticket`);
    }
  }

  const id = basename(path, ".md");
  const body = ticketFileRef(path);
  let items: Item[];
  try {
    items = listItems();
    const existing = items.find((it) => it.id === id || it.body === body);
    if (existing) return refuse(`already added as Ticket ${existing.id}: ${body}`);
  } catch (e) {
    if (e instanceof BacklogError) return refuse(e.message);
    throw e;
  }

  let hasUnmergedBlockers = false;
  if (header.blockedBy.length > 0) {
    if (header.blockedBy.includes(id)) {
      return refuse(`blocked-by: Ticket ${id} cannot block itself`);
    }
    const landedIds = new Set(
      readOutcomes()
        .filter((o) => o.project === header.project && o.state === "landed" && typeof o.ticket === "string")
        .map((o) => o.ticket as string),
    );
    const sameProjectTickets = new Map(
      items.filter((it) => it.kind === "ticket" && it.project === header.project).map((it) => [it.id, it]),
    );
    for (const blockerId of header.blockedBy) {
      if (!sameProjectTickets.has(blockerId) && !landedIds.has(blockerId)) {
        return refuse(`blocked-by: ${blockerId} is not a Ticket for ${header.project} in the Backlog or landed`);
      }
      if (!landedIds.has(blockerId)) {
        hasUnmergedBlockers = true;
      }
    }
    const visited = new Set<string>();
    const queue = [...header.blockedBy];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (cur === id) {
        return refuse(`blocked-by: circular dependency detected involving ${id}`);
      }
      if (visited.has(cur)) continue;
      visited.add(cur);
      const item = sameProjectTickets.get(cur);
      if (item === undefined) continue;
      const curHeader = readTicket(resolve(HOME_ROOT, item.body));
      if (typeof curHeader !== "string") {
        for (const next of curHeader.blockedBy) {
          if (!visited.has(next)) queue.push(next);
        }
      }
    }
  }

  if (header.who === "worker" && header.kind !== "parent") {
    const text = readFileSync(path, "utf8");
    const masterDir = join(projectsDir(), header.project);
    const fetched = await fetchOrigin(masterDir);
    if (fetched.error !== undefined) return refuse(fetched.error);
    const checks = checkWorkerTicket(header, text, masterDir, { hasUnmergedBlockers });
    if (checks.refusals.length > 0) {
      for (const r of checks.refusals) {
        console.error(`guild ticket add: ${r}`);
      }
      return 1;
    }
    for (const w of checks.warnings) {
      console.error(`guild ticket add: warning: ${w}`);
    }
  }
  let writtenNumber: number | undefined;
  if (ticketsMode !== "local") {
    const issue = issueFor(path);
    const problem = privateProblem(issue);
    if (problem !== undefined) return refuse(problem);
    const written = await createIssue(join(projectsDir(), header.project), id, issue, path);
    if ("error" in written) return refuse(`could not create the Ticket's Issue: ${written.error}`);
    if ("number" in written) {
      writtenNumber = written.number;
      const parentIssue = header.parent === undefined ? undefined : issueNumber(header.parent);
      if (parentIssue !== undefined) {
        const why = await linkSubIssue(join(projectsDir(), header.project), parentIssue, written.number);
        if (why !== undefined) console.error(`could not link Issue #${written.number} under #${parentIssue}: ${why}`);
      }
    }
  }
  const holdReason =
    header.kind === "parent"
      ? `Parent Ticket: ${(header.children ?? []).length} children`
      : header.who === "chief"
        ? "the Chief's work"
        : undefined;
  try {
    tasksAxi(["add", id, header.title, "--kind", "ticket", "--repo", header.project, "--body", body]);
    if (holdReason !== undefined) {
      holdTicket(id, PASSED_HOLD, holdReason);
    }
  } catch (e) {
    if (e instanceof BacklogError) return refuse(e.message);
    throw e;
  }
  const state = holdReason !== undefined ? "held" : "queued";
  console.log(`Added Ticket ${id} for ${header.project} (${state})${writtenNumber !== undefined ? `, Issue #${writtenNumber}` : ""}.`);
  return 0;
}

/** `guild ticket`: add (async: it may write the Issue), or issue and close, guarded against Backlog errors. */
function ticket(args: string[]): Promise<number> | number {
  return args[0] === "add" ? addTicket(args.slice(1)) : guarded(otherTicket)(args);
}

function otherTicket(args: string[]): number {
  if (args[0] === "issue") return printTicketIssue(args.slice(1));
  if (args[0] === "close") return closeTicket(args.slice(1));
  if (args[0] === "retry") return retryTicket(args.slice(1));
  console.error(`guild ticket: usage: guild ${TICKET_USAGE}`);
  return 1;
}

export const ticketCommand: Command = {
  name: "ticket",
  usage: TICKET_USAGE,
  summary: "Queue a Ticket from its file in state/tickets/<project>/, print its Issue, or close one",
  run: ticket,
};
