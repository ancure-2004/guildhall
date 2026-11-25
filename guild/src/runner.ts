/**
 * `guild run [<ticket-id>]` (ADR 0002, ADR 0007; docs/tickets/day-3 tickets 03, 04 and 07): the Runner.
 * One Runner runs on the machine at a time (runner.json names it). It keeps up to config.workers
 * queued Tickets in flight (runner-pool.ts), each on its own worktree and branch from the Project's main
 * (runner-ticket.ts): the setup command, the Worker hooks, then Attempts, each a fresh Worker and the Gate
 * (runner-gate.ts). The Gate's Project-code steps wait in the Verifier queue (runner-queue.ts). A Ticket left
 * in flight by a Runner that stopped is Blocked when the next `guild run` starts. Interrupting it (SIGINT or
 * SIGTERM) stops its running Workers' process groups first (runner-workers.ts).
 */
import { resolve } from "node:path";
import type { Command } from "./cli.ts";
import { readConfig } from "./config.ts";
import { HOME_ROOT } from "./home-root.ts";
import { removeRunnerLive, runningSince, writeRunnerLive, type RunnerLive } from "./runner-state.ts";
import { runPool } from "./runner-pool.ts";
import { stopAllWorkers } from "./runner-workers.ts";
import { blocked, recordEnd, STOPPED_REASON, type Seen } from "./runner-ticket.ts";
import { inFlightTickets, queuedTickets } from "./tickets.ts";
import { readTicket } from "./ticket.ts";

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Block each Ticket left in flight by a Runner that stopped (no live Runner now). */
function recoverStranded(): void {
  for (const item of inFlightTickets()) {
    const header = readTicket(resolve(HOME_ROOT, item.body));
    const seen: Seen = typeof header === "string" ? { role: "", model: "" } : { role: header.role, model: header.model };
    console.log(`${item.id}: blocked - ${STOPPED_REASON}`);
    recordEnd(item, blocked(STOPPED_REASON), seen);
  }
}

async function runQueued(args: string[]): Promise<number> {
  if (args.length > 1) {
    console.error("guild run: usage: guild run [<ticket-id>]");
    return 1;
  }
  const config = readConfig();
  if (typeof config === "string") {
    console.error(`guild run: ${config}`);
    return 1;
  }
  const running = runningSince();
  if (running !== undefined) {
    console.error(`guild run: a Runner is already running since ${running.since} (pid ${running.pid}); wait for it or stop it`);
    return 1;
  }
  const adapter = process.env.GUILD_ADAPTER;
  if (!adapter) {
    console.error("guild run: no Adapter yet: the real agy Adapter comes in Day 3 ticket 11; set GUILD_ADAPTER");
    return 1;
  }
  const only = args[0];
  if (only !== undefined && !queuedTickets().some((it) => it.id === only)) {
    console.error(`guild run: ${only} is not a queued Ticket (see guild today)`);
    return 1;
  }
  recoverStranded();
  if (queuedTickets().length === 0) {
    console.log("Nothing queued.");
    return 0;
  }

  const live: RunnerLive = { pid: process.pid, startedAt: new Date().toISOString(), inFlight: [], waiting: [] };
  writeRunnerLive(live);
  const onSignal = (signal: NodeJS.Signals) => {
    console.error(`guild run: ${signal}: stopping the running Workers; the next guild run Blocks the Tickets they held`);
    void stopAllWorkers().then(() => {
      removeRunnerLive();
      process.exit(signal === "SIGINT" ? 130 : 143);
    });
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  try {
    await runPool({ adapter, attempts: config.attempts, live }, config.workers, only);
  } finally {
    removeRunnerLive();
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }
  return 0;
}

export const runCommand: Command = {
  name: "run",
  usage: "run [<ticket-id>]",
  summary: "Work the queued Tickets (or one), up to config.workers at once, in worktrees: Worker, Gate, Verifier",
  async run(args) {
    try {
      return await runQueued(args);
    } catch (err) {
      console.error(`guild run: ${message(err)}`);
      return 1;
    }
  },
};
