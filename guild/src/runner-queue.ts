/**
 * The Verifier queue (ADR 0007; day-3 ticket 07): one lock on the whole machine that every Gate step
 * running Project code takes (the Seam tests, red-on-base, ./verify), so only one runs at a time, across
 * Tickets and across Runners. The lock is verifier-queue.json in the state folder, created exclusively
 * (runner-state.ts is its one writer). A lock whose holder is no longer a live guild process is stale and is
 * taken over. A Ticket that waits polls the lock every POLL_MS, so the other Tickets' Workers keep running,
 * and it is listed in runner.json's waiting Tickets while it waits.
 */
import { createVerifierLock, isLiveGuild, readVerifierLock, removeVerifierLock, writeRunnerLive, type RunnerLive } from "./runner-state.ts";

/** How often a waiting Ticket looks at the lock again. */
const POLL_MS = 200;

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/**
 * Wait for the Verifier queue for `ticket`, then resolve with the release function the Gate calls
 * when its Project-code steps are over. While the Ticket waits it is in `live.waiting`.
 */
export async function enterVerifierQueue(ticket: string, live: RunnerLive): Promise<() => void> {
  let waiting = false;
  while (!createVerifierLock({ pid: process.pid, ticket, since: new Date().toISOString() })) {
    if (!waiting) {
      waiting = true;
      live.waiting.push(ticket);
      writeRunnerLive(live);
    }
    const held = readVerifierLock();
    if (held === undefined || !isLiveGuild(held.pid)) removeVerifierLock();
    await sleep(POLL_MS);
  }
  if (waiting) {
    live.waiting = live.waiting.filter((t) => t !== ticket);
    writeRunnerLive(live);
  }
  return removeVerifierLock;
}
