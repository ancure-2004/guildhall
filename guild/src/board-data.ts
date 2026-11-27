/** What `guild board` shows, read from the Backlog, the Runner's live files and the outcome log. It only reads, and it never calls the network. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { listItems, prOf, type Item } from "./backlog.ts";
import { DEFAULT_CONFIG, readConfig } from "./config.ts";
import { parseFound } from "./found.ts";
import { HOME_ROOT } from "./home-root.ts";
import { isLiveGuild } from "./live-guild.ts";
import { readOutcomes } from "./outcomes-read.ts";
import { liveRunner, readVerifierLock } from "./runner-state.ts";
import { stateDir } from "./state.ts";
import { readTicket } from "./ticket.ts";

/** A Ticket a Worker is working on now. `role` is "?" when its Ticket file cannot be read. */
export type RunningTicket = { id: string; role: string; attempt: number; attempts: number; turns: number; turnStop: number };

/** One line of the Verifier queue: the Ticket holding the Verifier, or one waiting for it. */
export type QueueEntry = { id: string; holding: boolean };

export type BoardData = {
  runner: { live: boolean; slots: number; used: number };
  running: RunningTicket[];
  queue: QueueEntry[];
  ready: Array<{ id: string; pr: string }>;
  blocked: Array<{ id: string; reason: string }>;
  /** Requests not done, the ones Tickets found, how many of those were found by a Ticket that ended today, and how many of these were urgent. */
  requests: { queued: number; foundToday: number; urgent: number };
};

/** The highest Attempt number under a Ticket's run records (0 when it has none). */
function lastAttempt(ticket: string): number {
  const dir = join(stateDir(), "runs", ticket);
  if (!existsSync(dir)) return 0;
  return Math.max(0, ...readdirSync(dir).map((n) => Number(/^attempt-(\d+)$/.exec(n)?.[1] ?? 0)));
}

/** Tool calls an Attempt's Worker has made so far (one line of turns.log each). */
function turnsOf(ticket: string, attempt: number): number {
  try {
    return readFileSync(join(stateDir(), "runs", ticket, `attempt-${attempt}`, "state", "turns.log"), "utf8").split("\n").length - 1;
  } catch {
    return 0;
  }
}

/** A Ticket in flight: its Role from the Ticket file its Backlog entry names, its Attempt and its turns. */
function runningTicket(id: string, items: Item[]): RunningTicket {
  const config = readConfig();
  const { attempts, turns } = typeof config === "string" ? DEFAULT_CONFIG : config;
  const body = items.find((it) => it.id === id)?.body ?? "";
  const header = body === "" ? "" : readTicket(resolve(HOME_ROOT, body));
  const attempt = Math.max(1, lastAttempt(id));
  return { id, role: typeof header === "string" ? "?" : header.role, attempt, attempts, turns: turnsOf(id, attempt), turnStop: turns.stop };
}

/** Whether a Ticket's urgent FOUND item is the one this Request records (its last Attempt's log). */
function wasUrgent(ticket: string, body: string): boolean {
  try {
    const log = readFileSync(join(stateDir(), "runs", ticket, `attempt-${lastAttempt(ticket)}`, "worker.log"), "utf8");
    return parseFound(log).some((f) => f.urgent && `${f.text} (found by Ticket ${ticket})` === body);
  } catch {
    return false;
  }
}

/** Request counts: queued, and the ones found by a Ticket that ended today (the outcome log's `at`, local day). */
function requestCounts(items: Item[]): BoardData["requests"] {
  const requests = items.filter((it) => it.kind === "request" && it.state !== "done");
  const today = new Date().toDateString();
  const endedToday = new Set(readOutcomes().filter((o) => typeof o.at === "string" && new Date(o.at).toDateString() === today).map((o) => String(o.ticket)));
  const found = requests.flatMap((r) => {
    const ticket = /\(found by Ticket ([\w.-]+)\)$/.exec(r.body)?.[1];
    return ticket !== undefined && endedToday.has(ticket) ? [{ ticket, body: r.body }] : [];
  });
  return { queued: requests.length, foundToday: found.length, urgent: found.filter((f) => wasUrgent(f.ticket, f.body)).length };
}

/** Everything the board shows, read now. */
export function gatherBoard(): BoardData {
  const items = listItems();
  const live = liveRunner();
  const config = readConfig();
  const lock = readVerifierLock();
  const holder = lock !== undefined && isLiveGuild(lock.pid) ? lock.ticket : undefined;
  const queue: QueueEntry[] = [...(holder === undefined ? [] : [{ id: holder, holding: true }]), ...(live?.waiting ?? []).map((id) => ({ id, holding: false }))];
  const ticketItems = items.filter((it) => it.kind === "ticket");
  return {
    runner: { live: live !== undefined, slots: (typeof config === "string" ? DEFAULT_CONFIG : config).workers, used: live?.inFlight.length ?? 0 },
    running: (live?.inFlight ?? []).map((id) => runningTicket(id, items)),
    queue,
    ready: ticketItems.filter((it) => it.state === "ready").map((it) => ({ id: it.id, pr: prOf(it)?.replace(/^.*\/pull\//, "PR #") ?? it.reason })),
    blocked: ticketItems.filter((it) => it.state === "blocked").map((it) => ({ id: it.id, reason: it.reason.split("\n")[0] })),
    requests: requestCounts(items),
  };
}
