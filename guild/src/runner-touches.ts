/**
 * `touches:` keeps Tickets apart (spec 0003 story 9): two Tickets of the same Project whose `touches:` lists share a path are never in flight
 * together. A Ticket with no `touches:` (or one whose file cannot be read: runTicket Blocks that) never waits and is never waited for.
 */
import { resolve } from "node:path";
import type { Item } from "./backlog.ts";
import { HOME_ROOT } from "./home-root.ts";
import { readTicket } from "./ticket.ts";

/** What a Ticket will change: its Project and the files it lists, and where its Worker runs (C4.3: local and cloud slots are counted apart). */
export type Footprint = { project: string; touches: string[]; where: "local" | "cloud" };

/** The Footprint of a queued Ticket, from its file's header; undefined when the header cannot be read. */
export function footprintOf(item: Item): Footprint | undefined {
  const header = readTicket(resolve(HOME_ROOT, item.body));
  return typeof header === "string" ? undefined : { project: header.project, touches: header.touches, where: header.where };
}

/** The first path two Footprints share, when they are of the same Project; undefined when they are apart. */
export function sharedPath(a: Footprint, b: Footprint): string | undefined {
  return a.project === b.project ? a.touches.find((path) => b.touches.includes(path)) : undefined;
}

/** The Ticket in flight that `next` must wait for, with the path they share; undefined when none. */
export function blocker(next: Footprint | undefined, flying: Map<string, Footprint | undefined>): { id: string; path: string } | undefined {
  if (next === undefined) return undefined;
  for (const [id, other] of flying) {
    const path = other === undefined ? undefined : sharedPath(next, other);
    if (path !== undefined) return { id, path };
  }
  return undefined;
}
