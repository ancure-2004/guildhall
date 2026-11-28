/** What `guild board` shows, read from the Backlog, the Runner's live files and the outcome log. It only reads, and it never calls the network. */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { listItems, prOf, type Item } from "./backlog.ts";
import { DEFAULT_CONFIG, readConfig, stopFor } from "./config.ts";
import { foundByTicket, foundRequestText, parseFound } from "./found.ts";
import { HOME_ROOT } from "./home-root.ts";
import { readOutcomes } from "./outcomes-read.ts";
import { lastAttempt } from "./run-attempts.ts";
import { liveRunner } from "./runner-state.ts";
import { verifierQueue } from "./runner-status.ts";
import { stateDir } from "./state.ts";
import { readTicket } from "./ticket.ts";
import { readTurns } from "./turn-budget.ts";

/** A Ticket a Worker is working on now. `role` is "?" when its Ticket file cannot be read. */
export type RunningTicket = {
  id: string;
  role: string;
  attempt: number;
  attempts: number;
  turns: number;
  turnStop: number;
  where: "local" | "cloud";
  /** Cloud only: whole minutes since the Attempt started, the stop in minutes, pushes so far, and whole minutes since the last push (absent before one). */
  minutes?: number;
  minutesStop?: number;
  pushes?: number;
  sinceLastPush?: number;
};

/** One line of the Verifier queue: the Ticket holding the Verifier, or one waiting for it. */
export type QueueEntry = { id: string; holding: boolean };

export type BoardData = {
  runner: { live: boolean; slots: number; used: number; cloudSlots: number; cloudUsed: number };
  running: RunningTicket[];
  queue: QueueEntry[];
  ready: Array<{ id: string; pr: string }>;
  blocked: Array<{ id: string; reason: string }>;
  /** Requests not done, the ones Tickets found, how many of those were found by a Ticket that ended today, and how many of these were urgent. */
  requests: { queued: number; foundToday: number; urgent: number };
};

/** Whole minutes from an ISO time to now (0 when it is not a time or lies ahead). */
function minutesSince(at: unknown): number {
  const then = typeof at === "string" ? Date.parse(at) : NaN;
  return Number.isNaN(then) ? 0 : Math.max(0, Math.floor((Date.now() - then) / 60000));
}

/** A cloud Attempt's minutes and pushes from its `cloud-progress.json`; zero for both when it is missing or unreadable. */
function cloudProgress(dir: string, minutesStop: number): Pick<RunningTicket, "minutes" | "minutesStop" | "pushes" | "sinceLastPush"> {
  try {
    const p: unknown = JSON.parse(readFileSync(join(dir, "cloud-progress.json"), "utf8"));
    const { startedAt, pushes, lastPushAt } = p as { startedAt?: unknown; pushes?: unknown; lastPushAt?: unknown };
    return { minutes: minutesSince(startedAt), minutesStop, pushes: typeof pushes === "number" ? pushes : 0, ...(typeof lastPushAt === "string" ? { sinceLastPush: minutesSince(lastPushAt) } : {}) };
  } catch {
    return { minutes: 0, minutesStop, pushes: 0 };
  }
}

/** A Ticket in flight: its Role from the Ticket file its Backlog entry names, its Attempt and its turns. */
function runningTicket(id: string, items: Item[]): RunningTicket {
  const config = readConfig();
  const { attempts, turns, cloud } = typeof config === "string" ? DEFAULT_CONFIG : config;
  const body = items.find((it) => it.id === id)?.body ?? "";
  const header = body === "" ? "" : readTicket(resolve(HOME_ROOT, body));
  const attempt = Math.max(1, lastAttempt(id));
  const dir = join(stateDir(), "runs", id, `attempt-${attempt}`);
  const where = typeof header === "string" ? "local" : header.where;
  const base = { id, role: typeof header === "string" ? "?" : (header.role ?? "?"), attempt, attempts, turns: readTurns(join(dir, "state")).used, turnStop: stopFor(turns.stop, 0), where };
  return where === "cloud" ? { ...base, ...cloudProgress(dir, cloud.minutes) } : base;
}

/** Whether a Ticket's urgent FOUND item is the one this Request records (its last Attempt's log). */
function wasUrgent(ticket: string, body: string): boolean {
  try {
    const log = readFileSync(join(stateDir(), "runs", ticket, `attempt-${lastAttempt(ticket)}`, "worker.log"), "utf8");
    return parseFound(log).some((f) => f.urgent && foundRequestText(f.text, ticket) === body);
  } catch {
    return false;
  }
}

/** Whether an outcome line's time falls on today's date (local). */
const isToday = (at: unknown): boolean => typeof at === "string" && new Date(at).toDateString() === new Date().toDateString();

/** Request counts: queued, and the ones found by a Ticket that ended today (the outcome log's `at`, local day). */
function requestCounts(items: Item[]): BoardData["requests"] {
  const requests = items.filter((it) => it.kind === "request" && it.state !== "done");
  const endedToday = new Set(readOutcomes().filter((o) => isToday(o.at)).map((o) => String(o.ticket)));
  const found = requests.flatMap((r) => {
    const ticket = foundByTicket(r.body);
    return ticket !== undefined && endedToday.has(ticket) ? [{ ticket, body: r.body }] : [];
  });
  return { queued: requests.length, foundToday: found.length, urgent: found.filter((f) => wasUrgent(f.ticket, f.body)).length };
}

/** Everything the board shows, read now. */
export function gatherBoard(): BoardData {
  const items = listItems();
  const live = liveRunner();
  const config = readConfig();
  const { holder, waiting } = verifierQueue();
  const queue: QueueEntry[] = [...(holder ? [{ id: holder.ticket, holding: true }] : []), ...waiting.map((id) => ({ id, holding: false }))];
  const readyToday = new Set(readOutcomes().filter((o) => o.state === "ready" && isToday(o.at)).map((o) => String(o.ticket)));
  const ticketItems = items.filter((it) => it.kind === "ticket");
  const running = (live?.inFlight ?? []).map((id) => runningTicket(id, items));
  const cloudUsed = running.filter((r) => r.where === "cloud").length;
  const { workers, cloud } = typeof config === "string" ? DEFAULT_CONFIG : config;
  return {
    runner: { live: live !== undefined, slots: workers, used: running.length - cloudUsed, cloudSlots: cloud.workers, cloudUsed },
    running,
    queue,
    ready: ticketItems.filter((it) => it.state === "ready" && readyToday.has(it.id)).map((it) => ({ id: it.id, pr: prOf(it)?.replace(/^.*\/pull\//, "PR #") ?? it.reason })),
    blocked: ticketItems.filter((it) => it.state === "blocked").map((it) => ({ id: it.id, reason: it.reason.split("\n")[0] })),
    requests: requestCounts(items),
  };
}
