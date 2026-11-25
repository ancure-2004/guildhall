/**
 * The Runner's concurrency loop (day-3 ticket 07): it keeps up to `workers` Tickets in flight, each one a
 * runTicket promise. Whenever one ends, the queue is read again and the next queued Ticket starts, in
 * Backlog order, so Tickets queued meanwhile are picked up. With `only` (a named Ticket), just that one runs.
 * It returns when no Ticket is in flight and none is left to start.
 */
import type { Item } from "./backlog.ts";
import { runTicket, type Settings } from "./runner-ticket.ts";
import { interrupted } from "./runner-workers.ts";
import { queuedTickets } from "./tickets.ts";

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** One Ticket's run, whose own errors are printed and never reach the loop. */
async function runOne(item: Item, settings: Settings): Promise<void> {
  try {
    await runTicket(item, settings);
  } catch (err) {
    console.error(`${item.id}: could not finish: ${message(err)}`);
  }
}

/** Run the queued Tickets, up to `workers` at once, until none is left to start and none is in flight. */
export async function runPool(settings: Settings, workers: number, only: string | undefined): Promise<void> {
  const tried = new Set<string>();
  const running = new Map<string, Promise<void>>();
  for (;;) {
    while (running.size < workers && !interrupted()) {
      const next = queuedTickets().find((it) => !tried.has(it.id) && (only === undefined || it.id === only));
      if (!next) break;
      tried.add(next.id);
      running.set(
        next.id,
        runOne(next, settings).finally(() => running.delete(next.id)),
      );
    }
    if (running.size === 0) return;
    await Promise.race(running.values());
  }
}
