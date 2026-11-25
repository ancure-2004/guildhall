/**
 * The Runner's concurrency loop (day-3 ticket 07): it keeps up to `workers` Tickets in flight, each one a
 * runTicket promise. Whenever one ends, the queue is read again and the next queued Ticket starts, in
 * Backlog order, so Tickets queued meanwhile are picked up. With `only` (a named Ticket), just that one runs.
 * It returns when no Ticket is in flight and none is left to start. Once the Home's machinery changed during a
 * Worker (runner-alarm.ts), it starts no more; the Tickets in flight finish.
 */
import type { Item } from "./backlog.ts";
import { errorMessage } from "./errors.ts";
import { runTicket, type RunOptions } from "./runner-ticket.ts";
import { newTicketsHalt } from "./runner-alarm.ts";
import { interrupted } from "./process-group.ts";
import { queuedTickets } from "./tickets.ts";


/** One Ticket's run, whose own errors are printed and never reach the loop. */
async function runOne(item: Item, options: RunOptions): Promise<void> {
  try {
    await runTicket(item, options);
  } catch (err) {
    console.error(`${item.id}: could not finish: ${errorMessage(err)}`);
  }
}

/** Run the queued Tickets, up to `workers` at once, until none is left to start and none is in flight. */
export async function runPool(options: RunOptions, workers: number, only: string | undefined): Promise<void> {
  const tried = new Set<string>();
  const running = new Map<string, Promise<void>>();
  for (;;) {
    while (running.size < workers && !interrupted() && newTicketsHalt() === undefined) {
      const next = queuedTickets().find((it) => !tried.has(it.id) && (only === undefined || it.id === only));
      if (!next) break;
      tried.add(next.id);
      running.set(
        next.id,
        runOne(next, options).finally(() => running.delete(next.id)),
      );
    }
    if (running.size === 0) return;
    await Promise.race(running.values());
  }
}
