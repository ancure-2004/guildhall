/**
 * Waiting (watch-and-ci-fix.2; GLOSSARY): a queued Ticket whose `blocked-by:` blockers have not all
 * Landed (state/outcomes.jsonl) or been marked done in the Backlog yet. Its Backlog state stays `queued`.
 */
import { resolve } from "node:path";
import type { Item } from "../tickets/backlog.ts";
import { HOME_ROOT } from "../config/home-root.ts";
import { readOutcomes } from "./outcomes-read.ts";
import { readTicket } from "../tickets/ticket.ts";

/** All Ticket IDs that are `done` in the Backlog or `landed` in state/outcomes.jsonl. */
export function doneTicketIds(items: Item[]): Set<string> {
  const done = new Set(items.filter((it) => it.kind === "ticket" && it.state === "done").map((it) => it.id));
  for (const o of readOutcomes()) {
    if (o.state === "landed" && typeof o.ticket === "string") done.add(o.ticket);
  }
  return done;
}

/** Unmerged `blocked-by:` blocker IDs for `item`, or `[]` when none (or when the header cannot be read). */
export function waitingOn(item: Item, doneIds: Set<string>): string[] {
  if (item.body.trim() === "") return [];
  const header = readTicket(resolve(HOME_ROOT, item.body));
  if (typeof header === "string" || header.blockedBy.length === 0) return [];
  return header.blockedBy.filter((id) => !doneIds.has(id));
}

/** Format `waiting on <ids>` (with `(Blocked)` for any blocker whose Backlog state is `held`). */
export function formatWaiting(blockers: string[], items: Item[]): string {
  if (blockers.length === 0) return "";
  const byId = new Map(items.filter((it) => it.kind === "ticket").map((it) => [it.id, it]));
  const parts = blockers.map((id) => (byId.get(id)?.state === "held" ? `${id} (Blocked)` : id));
  return `waiting on ${parts.join(", ")}`;
}
