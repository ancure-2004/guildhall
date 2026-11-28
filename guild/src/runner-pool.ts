/**
 * The Runner's concurrency loop (day-3 ticket 07): it keeps up to `workers` Tickets in flight, each one a
 * runTicket promise. Whenever one ends, the queue is read again and the next queued Ticket starts, in
 * Backlog order, so Tickets queued meanwhile are picked up. With `only` (a named Ticket), just that one runs.
 * A queued Ticket whose `touches:` share a path with one in flight (same Project) is skipped for now, once said (runner-touches.ts); the next
 * queued Ticket that does not overlap starts, and the skipped one starts when the other ends. It returns when no Ticket is in flight and none is left to start. Once the Home's machinery changed
 * (runner-alarm.ts), it starts no more; the Tickets in flight finish.
 */
import type { Item } from "./backlog.ts";
import { errorMessage } from "./errors.ts";
import { runTicket, type RunOptions } from "./runner-ticket.ts";
import { newTicketsHalt } from "./runner-alarm.ts";
import { interrupted } from "./process-group.ts";
import { queuedTickets } from "./tickets.ts";
import { blocker, footprintOf, type Footprint } from "./runner-touches.ts";


/** One Ticket's run, whose own errors are printed and never reach the loop. */
async function runOne(item: Item, options: RunOptions): Promise<void> {
  try {
    await runTicket(item, options);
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

/** Run the queued Tickets, up to `workers` at once, until none is left to start and none is in flight. */
export async function runPool(options: RunOptions, workers: number, only: string | undefined): Promise<void> {
  const tried = new Set<string>();
  const running = new Map<string, Promise<void>>();
  const flying = new Map<string, Footprint | undefined>();
  const said = new Set<string>();
  for (;;) {
    while (running.size < workers && !interrupted() && newTicketsHalt(options.alarm) === undefined) {
      const next = queuedTickets().find((it) => !tried.has(it.id) && (only === undefined || it.id === only) && !waits(it, flying, said));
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
  }
}
