/**
 * The Runner's concurrency loop (day-3 ticket 07; spec 0003 story 9): it keeps up to `workers` local and `cloud.workers` cloud Tickets
 * in flight (C4.3), each one a runTicket promise. Whenever one ends, the queue is read again and, in watch mode, `pollCi` refreshes
 * actionable CI failures before the next queued Ticket starts so failed Ready PRs do not stall behind the queue. With `only` (a named
 * Ticket), just that one runs. A queued Ticket whose `touches:` share a path with one in flight (same Project) is skipped for now, once
 * said; the next queued Ticket that does not overlap starts, and the skipped one starts when the other ends. It returns when no Ticket
 * is in flight and none is left to start. Once the Home's machinery changed (runner/alarm.ts), it starts no more; the Tickets in flight
 * finish.
 */
import { resolve } from "node:path";
import { listItems, type Item } from "../tickets/backlog.ts";
import { errorMessage } from "../config/errors.ts";
import { HOME_ROOT } from "../config/home-root.ts";
import { interrupted } from "../sandbox/process-group.ts";
import { readTicket } from "../tickets/ticket.ts";
import { queuedTickets } from "../tickets/tickets.ts";
import { doneTicketIds, waitingOn } from "../board/waiting.ts";
import { newTicketsHalt } from "./alarm.ts";
import { type CiFailure } from "./ci-watch.ts";
import { runTicket, type RunOptions } from "./ticket.ts";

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

/** One Ticket's run, whose own errors are printed and never reach the loop. */
async function runOne(item: Item, options: RunOptions, ciFix?: CiFailure): Promise<void> {
  try {
    await runTicket(item, options, ciFix);
  } catch (err) {
    console.error(`${item.id}: could not finish: ${errorMessage(err)}`);
  }
}

/** Whether `it` must wait for a Ticket in flight; says so once per wait. */
function waits(it: Item, flying: Map<string, Footprint | undefined>, said: Set<string>): boolean {
  const other = blocker(footprintOf(it), flying);
  if (other === undefined) return false;
  if (!said.has(`${it.id} ${other.id}`)) {
    said.add(`${it.id} ${other.id}`);
    console.log(`${it.id}: waits for ${other.id} (both touch ${other.path})`);
  }
  return true;
}

/** Whether `it` must wait for unmerged `blocked-by:` blockers; says so once per wait. */
function waitsOnBlockers(it: Item, doneIds: Set<string>, said: Set<string>): boolean {
  const blockers = waitingOn(it, doneIds);
  if (blockers.length === 0) return false;
  const key = `blocked-by ${it.id} ${blockers.join(",")}`;
  if (!said.has(key)) {
    said.add(key);
    console.log(`${it.id}: waiting on ${blockers.join(", ")}`);
  }
  return true;
}

/** How many Tickets of each kind may be in flight at once: `workers` local, `cloud.workers` cloud (C4.3). */
export type Slots = { local: number; cloud: number };

/** Where a queued Ticket's Worker runs: its header's `where`, local when the header cannot be read (runTicket Blocks that one). */
const whereOf = (footprint: Footprint | undefined): "local" | "cloud" => footprint?.where ?? "local";

/** Run the queued Tickets (and any CI-fix cycles), up to the slots of each kind at once, until none is left to start and none is in flight. */
export async function runPool(
  options: RunOptions,
  slots: Slots,
  only: string | undefined,
  ciFailures: CiFailure[] = [],
  pollCi?: (inFlight: ReadonlySet<string>) => CiFailure[],
): Promise<void> {
  const tried = new Set<string>();
  const triedCi = new Set<string>();
  const running = new Map<string, Promise<void>>();
  const flying = new Map<string, Footprint | undefined>();
  const said = new Set<string>();
  const used = (kind: "local" | "cloud") => [...flying.values()].filter((f) => whereOf(f) === kind).length;
  const free = (kind: "local" | "cloud") => used(kind) < slots[kind];
  let activeCiFailures = [...ciFailures];
  for (;;) {
    const items = listItems();
    const doneIds = doneTicketIds(items);
    while ((free("local") || free("cloud")) && !interrupted() && newTicketsHalt(options.alarm) === undefined) {
      const nextCi = activeCiFailures.find((f) => {
        const key = `${f.ticket}@${f.headRefOid}`;
        if (triedCi.has(key) || flying.has(f.ticket) || (only !== undefined && f.ticket !== only)) return false;
        const item = items.find((it) => it.id === f.ticket && it.state === "ready");
        if (!item) return false;
        return free(whereOf(footprintOf(item))) && !waits(item, flying, said);
      });
      if (nextCi) {
        const ciItem = items.find((it) => it.id === nextCi.ticket && it.state === "ready")!;
        triedCi.add(`${nextCi.ticket}@${nextCi.headRefOid}`);
        flying.set(ciItem.id, footprintOf(ciItem));
        running.set(
          ciItem.id,
          runOne(ciItem, options, nextCi).finally(() => {
            running.delete(ciItem.id);
            flying.delete(ciItem.id);
          }),
        );
        continue;
      }
      const next = queuedTickets().find((it) => !tried.has(it.id) && (only === undefined || it.id === only) && free(whereOf(footprintOf(it))) && !waitsOnBlockers(it, doneIds, said) && !waits(it, flying, said));
      if (!next) break;
      tried.add(next.id);
      flying.set(next.id, footprintOf(next));
      running.set(
        next.id,
        runOne(next, options).finally(() => {
          running.delete(next.id);
          flying.delete(next.id);
        }),
      );
    }
    if (running.size === 0) return;
    await Promise.race(running.values());
    if (pollCi !== undefined && (free("local") || free("cloud")) && !interrupted() && newTicketsHalt(options.alarm) === undefined) {
      activeCiFailures = pollCi(new Set(flying.keys()));
    }
  }
}
