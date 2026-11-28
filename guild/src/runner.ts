/**
 * `guild run [<ticket-id>]` (ADR 0002, ADR 0007; docs/tickets/day-3 tickets 03, 04 and 07): the Runner.
 * One Runner runs on the machine at a time: it claims runner.json exclusively before anything else, and
 * refuses when a live one holds it. It keeps up to config.workers queued Tickets in flight (runner-pool.ts),
 * each in its own copy of the Project (a clone) on its own branch from origin/main or main (runner-ticket.ts): the setup command, the
 * Worker hooks, then Attempts, each a fresh Worker and the Gate (runner-gate.ts). The Gate's Project-code
 * steps wait in the Verifier queue (runner-queue.ts). Only after the claim, a Ticket left in flight by a
 * Runner that stopped is Blocked. The run's fingerprint alarm (runner-alarm.ts) takes one baseline after the claim;
 * a change to the Home's machinery or the agy plugin Blocks the Ticket that noticed it, notifies the Master, and
 * halts new Tickets for the machinery (a plugin change is reinstalled instead). Once the claim is made and stranded Tickets are Blocked, the run lands merged PRs as `guild today` does (landed.ts), before it picks Tickets. Each run ends with one notification
 * (found.ts): on every end, and on an interrupt, which also stops every running process group first
 * (process-group.ts) and starts nothing new.
 */
import { join, resolve } from "node:path";
import type { Command } from "./cli.ts";
import { readConfig } from "./config.ts";
import { errorMessage } from "./errors.ts";
import { HOME_ROOT } from "./home-root.ts";
import { interrupted, STOPPED_REASON, stopAllGroups } from "./process-group.ts";
import { outcomeCounts, startedWith } from "./runner-started.ts";
import { claimRunner, removeRunnerLive, type RunnerLive } from "./runner-state.ts";
import { clock } from "./runner-status.ts";
import { runPool } from "./runner-pool.ts";
import { cloudAdapter } from "./runner-cloud.ts";
import { newTicketsHalt, startAlarm } from "./runner-alarm.ts";
import { endHold } from "./end-hold.ts";
import { blocked, recordEnd, type Seen } from "./runner-end.ts";
import { newTally, notifyRunEnd } from "./found.ts";
import { inFlightTickets, queuedTickets, holdTicket } from "./tickets.ts";
import { readOutcomes } from "./outcomes-read.ts";
import { readTicket } from "./ticket.ts";
import { listItems } from "./backlog.ts";
import { landedPass } from "./landed.ts";

/** The text a failed hold write adds to an outcome line's reason (runner-ticket.ts `recordEnd`). */
const HOLD_FAILURE = "; recording the end failed:";

/**
 * The hold to put back for a Ticket that already ended: the log has more lines for it than it had at its last start.
 * Undefined when it did not (no line after the start, no marker, or a last line that is not an end).
 */
function endedHold(id: string, lines: Array<Record<string, unknown>>, counts: Map<string, number>) {
  const started = startedWith(id);
  if (started === undefined || (counts.get(id) ?? 0) <= started) return undefined;
  const last = lines.filter((o) => o.ticket === id).pop();
  const state = last?.state;
  if (typeof last?.reason !== "string" || (state !== "held" && state !== "ready" && state !== "blocked")) return undefined;
  const cut = last.reason.indexOf(HOLD_FAILURE);
  return endHold({ state, reason: cut < 0 ? last.reason : last.reason.slice(0, cut), ...(typeof last.pr === "string" ? { pr: last.pr } : {}) });
}

/**
 * Block each Ticket left in flight by a Runner that stopped (called only after this Runner claimed runner.json).
 * A Ticket that already ended (an outcome line came after its start) gets its own hold back from that line, with no new outcome line.
 */
function recoverStranded(): void {
  const lines = readOutcomes();
  const counts = outcomeCounts(lines);
  for (const item of inFlightTickets()) {
    const hold = endedHold(item.id, lines, counts);
    if (hold !== undefined) {
      try {
        holdTicket(item.id, hold.kind, hold.reason);
        console.log(`${item.id}: its end was recorded but not held; the hold is put back - ${hold.reason}`);
      } catch (err) {
        console.error(`${item.id}: could not put its hold back: ${errorMessage(err)}`);
      }
      continue;
    }
    const header = readTicket(resolve(HOME_ROOT, item.body));
    const seen: Seen = typeof header === "string" ? { role: "", model: "", where: "local" } : { role: header.role ?? "", model: header.model ?? "", where: header.where };
    console.log(`${item.id}: blocked - ${STOPPED_REASON}`);
    recordEnd(item, blocked(STOPPED_REASON), seen);
  }
}

/**
 * Run the queued Tickets (or the one named) as this Runner, after its claim; the claim is released at the end.
 * The end-of-run notification is sent once, in the finally, and once more on an interrupt (before the exit) with
 * "interrupted" in its body; whichever comes first sends it, the other does nothing.
 */
async function runClaimed(live: RunnerLive, options: { adapter: string; attempts: number; workers: number; cloudWorkers: number; cloudMinutes: number; reviewerModel: string }, only: string | undefined): Promise<number> {
  const tally = newTally();
  const alarm = startAlarm();
  let announced = false;
  const announce = () => {
    if (announced) return;
    announced = true;
    notifyRunEnd(tally, interrupted());
  };
  const onSignal = (signal: NodeJS.Signals) => {
    console.error(`guild run: ${signal}: stopping the running processes; the next guild run Blocks the Tickets they held`);
    void stopAllGroups().then(() => {
      announce();
      removeRunnerLive();
      process.exit(signal === "SIGINT" ? 130 : 143);
    });
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  try {
    recoverStranded();
    for (const line of landedPass(listItems()).lines) console.log(line);
    if (queuedTickets().length === 0) {
      console.log("Nothing queued.");
      return 0;
    }
    await runPool({ adapter: options.adapter, cloudAdapter: cloudAdapter(), cloudMinutes: options.cloudMinutes, attempts: options.attempts, reviewerModel: options.reviewerModel, live, tally, alarm }, { local: options.workers, cloud: options.cloudWorkers }, only);
    const halt = newTicketsHalt(alarm);
    if (halt !== undefined) console.log(`guild run: ${halt}`);
    return 0;
  } finally {
    announce();
    removeRunnerLive();
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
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
  const adapter = process.env.GUILD_ADAPTER || join(HOME_ROOT, "adapters/agy/worker.ts");
  const only = args[0];
  if (only !== undefined && !queuedTickets().some((it) => it.id === only)) {
    console.error(`guild run: ${only} is not a queued Ticket (see guild today)`);
    return 1;
  }
  const live: RunnerLive = { pid: process.pid, startedAt: new Date().toISOString(), inFlight: [], waiting: [] };
  const held = claimRunner(live);
  if (held !== undefined) {
    console.error(`guild run: a Runner is already running since ${clock(held.startedAt)} (pid ${held.pid}); wait for it or stop it`);
    return 1;
  }
  return runClaimed(live, { adapter, attempts: config.attempts, workers: config.workers, cloudWorkers: config.cloud.workers, cloudMinutes: config.cloud.minutes, reviewerModel: config.reviewer.model }, only);
}

export const runCommand: Command = {
  name: "run",
  usage: "run [<ticket-id>]",
  summary: "Work the queued Tickets (or one), up to config.workers at once, in Ticket copies: Worker, Gate, Verifier",
  async run(args) {
    try {
      return await runQueued(args);
    } catch (err) {
      console.error(`guild run: ${errorMessage(err)}`);
      return 1;
    }
  },
};
