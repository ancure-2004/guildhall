/**
 * `guild run [<ticket-id>]` (ADR 0002, ADR 0007; docs/tickets/day-3 tickets 03, 04 and 07): the Runner.
 * One Runner runs on the machine at a time: it claims runner.json exclusively before anything else, and
 * refuses when a live one holds it. It keeps up to config.workers queued Tickets in flight (runner/pool.ts),
 * each in its own copy of the Project (a clone) on its own branch from origin/main or main (runner/ticket.ts): the setup command, the
 * Worker hooks, then Attempts, each a fresh Worker and the Gate (gate/run.ts). The Gate's Project-code
 * steps wait in the Verifier queue (gate/run.ts). Only after the claim, a Ticket left in flight by a
 * Runner that stopped is Blocked. The run's fingerprint alarm (runner/alarm.ts) takes one baseline after the claim;
 * a change to the Home's machinery or the agy plugin Blocks the Ticket that noticed it, notifies the Master, and
 * halts new Tickets for the machinery (a plugin change is reinstalled instead). Once the claim is made and stranded Tickets are Blocked, the run lands merged PRs as `guild today` does (landed.ts), before it picks Tickets. Each run ends with one notification
 * (found.ts): on every end, and on an interrupt, which also stops every running process group first
 * (process-group.ts) and starts nothing new.
 */
import { resolve } from "node:path";
import { pollCiFirstReviews, pollCiWatch, type CiFailure } from "./ci-watch.ts";
import { listItems } from "../tickets/backlog.ts";
import type { Command } from "../cli.ts";
import { ADAPTER_NAMES, readConfig, type AdapterName, type ReviewMode } from "../config/config.ts";
import { errorMessage } from "../config/errors.ts";
import { newTally, notifyRunEnd } from "../tickets/found.ts";
import { HOME_ROOT, resolveAdapterScript } from "../config/home-root.ts";
import { landedPass } from "../tickets/landed.ts";
import { readOutcomes } from "../board/outcomes-read.ts";
import { interrupted, STOPPED_REASON, stopAllGroups } from "../sandbox/process-group.ts";
import { readTicket } from "../tickets/ticket.ts";
import { holdTicket, inFlightTickets, queuedTickets } from "../tickets/tickets.ts";
import { doneTicketIds, waitingOn } from "../board/waiting.ts";
import { newTicketsHalt, startAlarm } from "./alarm.ts";
import { cloudAdapter } from "./cloud.ts";
import { blocked, endedHold, outcomeCounts, recordEnd, type Seen } from "./lifecycle.ts";
import { runPool } from "./pool.ts";
import { claimRunner, removeRunnerLive, writeRunnerLive, type RunnerLive } from "./state.ts";
import { clock } from "./status.ts";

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

/** Sleep for `ms` milliseconds, resolving early if `signal` aborts. */
function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Run the queued Tickets (or the one named) as this Runner, after its claim; the claim is released at the end.
 * The end-of-run notification is sent once, in the finally, and once more on an interrupt (before the exit) with
 * "interrupted" in its body; whichever comes first sends it, the other does nothing.
 */
async function runClaimed(live: RunnerLive, options: { adapter: string; adapterName: AdapterName; reviewerAdapter: string; reviewerAdapterName: AdapterName; attempts: number; workers: number; cloudWorkers: number; cloudMinutes: number; reviewerModel: string; reviewerFastModel: string; reviewMode: ReviewMode; watch?: { intervalSeconds: number } }, only: string | undefined): Promise<number> {
  const tally = newTally();
  const alarm = startAlarm(options.adapterName === "agy" || options.reviewerAdapterName === "agy" ? "agy" : options.adapterName);
  const sleepAbort = new AbortController();
  let announced = false;
  const announce = () => {
    if (announced) return;
    announced = true;
    notifyRunEnd(tally, interrupted());
  };
  const onSignal = (signal: NodeJS.Signals) => {
    console.error(`guild run: ${signal}: stopping the running processes; the next guild run Blocks the Tickets they held`);
    sleepAbort.abort();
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
    if (!options.watch) {
      for (const line of (await landedPass(listItems())).lines) console.log(line);
      if (queuedTickets().length === 0) {
        console.log("Nothing queued.");
        return 0;
      }
      await runPool({ adapter: options.adapter, adapterName: options.adapterName, reviewerAdapter: options.reviewerAdapter, reviewerAdapterName: options.reviewerAdapterName, cloudAdapter: cloudAdapter(), cloudMinutes: options.cloudMinutes, attempts: options.attempts, reviewerModel: options.reviewerModel, reviewerFastModel: options.reviewerFastModel, reviewMode: options.reviewMode, live, tally, alarm }, { local: options.workers, cloud: options.cloudWorkers }, only);
      const halt = newTicketsHalt(alarm);
      if (halt !== undefined) console.log(`guild run: ${halt}`);
      return 0;
    }
    const intervalSeconds = options.watch.intervalSeconds;
    while (!sleepAbort.signal.aborted) {
      delete live.watching;
      writeRunnerLive(live);
      for (const line of (await landedPass(listItems())).lines) console.log(line);
      const cfg = readConfig();
      const maxCiFixes = typeof cfg === "string" ? 2 : cfg.watch.maxCiFixes;
      const reviewFailures = options.reviewMode === "ci-first"
        ? await pollCiFirstReviews({
            adapter: options.reviewerAdapter,
            adapterName: options.reviewerAdapterName,
            reviewerModel: options.reviewerModel,
            reviewerFastModel: options.reviewerFastModel,
            maxRetries: maxCiFixes,
          })
        : [];
      const ciFailures = mergeCiFailures(reviewFailures, pollCiWatch(maxCiFixes));
      if (queuedTickets().length > 0 || ciFailures.length > 0) {
        await runPool(
          { adapter: options.adapter, adapterName: options.adapterName, reviewerAdapter: options.reviewerAdapter, reviewerAdapterName: options.reviewerAdapterName, cloudAdapter: cloudAdapter(), cloudMinutes: options.cloudMinutes, attempts: options.attempts, reviewerModel: options.reviewerModel, reviewerFastModel: options.reviewerFastModel, reviewMode: options.reviewMode, live, tally, alarm },
          { local: options.workers, cloud: options.cloudWorkers },
          only,
          ciFailures,
          (inFlight) => pollCiWatch(maxCiFixes, inFlight),
        );
        const halt = newTicketsHalt(alarm);
        if (halt !== undefined) {
          console.log(`guild run: ${halt}`);
          break;
        }
      }
      if (sleepAbort.signal.aborted) break;
      live.watching = { intervalSeconds, nextPollAt: new Date(Date.now() + intervalSeconds * 1000).toISOString() };
      writeRunnerLive(live);
      await sleepAbortable(intervalSeconds * 1000, sleepAbort.signal);
    }
    return 0;
  } finally {
    announce();
    removeRunnerLive();
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }
}

function parseRunArgs(args: string[]): { watch: boolean; interval?: number; only?: string } | string {
  let watch = false;
  let interval: number | undefined;
  let only: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--watch") {
      watch = true;
    } else if (arg === "--interval") {
      const raw = args[++i];
      if (raw === undefined) return "guild run: --interval requires a whole number of seconds";
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 1) return "guild run: --interval must be a whole number of at least 1";
      interval = n;
    } else if (arg.startsWith("-")) {
      return `guild run: unknown option ${arg}`;
    } else if (only === undefined) {
      only = arg;
    } else {
      return "guild run: usage: guild run [--watch] [--interval <sec>] [<ticket-id>]";
    }
  }
  if (watch && only !== undefined) return "guild run: --watch cannot be used with a single <ticket-id>";
  return { watch, interval, only };
}

async function runQueued(args: string[]): Promise<number> {
  const parsed = parseRunArgs(args);
  if (typeof parsed === "string") {
    console.error(parsed);
    return 1;
  }
  const config = readConfig();
  if (typeof config === "string") {
    console.error(`guild run: ${config}`);
    return 1;
  }
  const override = process.env.GUILD_ADAPTER;
  const isKnownOverride = override !== undefined && (ADAPTER_NAMES as readonly string[]).includes(override);
  const adapterName: AdapterName = isKnownOverride ? (override as AdapterName) : config.adapter;
  const adapter = override && !isKnownOverride
    ? override
    : resolveAdapterScript(`${adapterName}/worker`, import.meta.filename);
  const reviewerAdapterName: AdapterName = config.reviewer.adapter;
  const reviewerAdapter = override && !isKnownOverride
    ? override
    : resolveAdapterScript(`${reviewerAdapterName}/worker`, import.meta.filename);
  const { only } = parsed;
  if (only !== undefined) {
    const target = queuedTickets().find((it) => it.id === only);
    if (target === undefined) {
      console.error(`guild run: ${only} is not a queued Ticket (see guild today)`);
      return 1;
    }
    const blockers = waitingOn(target, doneTicketIds(listItems()));
    if (blockers.length > 0) {
      console.error(`guild run: ${only} is waiting on ${blockers.join(", ")}`);
      return 1;
    }
  }
  const live: RunnerLive = { pid: process.pid, startedAt: new Date().toISOString(), inFlight: [], waiting: [] };
  const held = claimRunner(live);
  if (held !== undefined) {
    console.error(`guild run: a Runner is already running since ${clock(held.startedAt)} (pid ${held.pid}); wait for it or stop it`);
    return 1;
  }
  const watch = parsed.watch ? { intervalSeconds: parsed.interval ?? config.watch.intervalSeconds } : undefined;
  return runClaimed(live, { adapter, adapterName, reviewerAdapter, reviewerAdapterName, attempts: config.attempts, workers: config.workers, cloudWorkers: config.cloud.workers, cloudMinutes: config.cloud.minutes, reviewerModel: config.reviewer.model ?? "", reviewerFastModel: config.reviewer.fastModel ?? "", reviewMode: config.review.mode, watch }, only);
}

/** Merge two CiFailure lists, deduplicating by ticket and commit SHA. */
function mergeCiFailures(primary: CiFailure[], secondary: CiFailure[]): CiFailure[] {
  const seen = new Set<string>();
  const out: CiFailure[] = [];
  for (const f of [...primary, ...secondary]) {
    const key = `${f.ticket}@${f.headRefOid}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(f);
  }
  return out;
}

export const runCommand: Command = {
  name: "run",
  usage: "run [--watch] [--interval <sec>] [<ticket-id>]",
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
