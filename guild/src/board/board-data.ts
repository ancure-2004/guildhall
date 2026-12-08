/** What `guild board` shows, read from the Backlog, the Runner's live files and the outcome log. It only reads, and it never calls the network. */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { listItems, prOf, type Item } from "../tickets/backlog.ts";
import { DEFAULT_CONFIG, readConfig, stopFor } from "../config/config.ts";
import { foundByTicket, foundRequestText, parseFound } from "../tickets/found.ts";
import { gitSync, trustedGitDir } from "../sandbox/git-safe.ts";
import { HOME_ROOT } from "../config/home-root.ts";
import { readOutcomes } from "./outcomes-read.ts";
import { lastAttempt } from "../tickets/run-attempts.ts";
import { liveRunner } from "../runner/state.ts";
import { verifierQueue } from "../runner/status.ts";
import { stateDir } from "../config/state.ts";
import { readTicket } from "../tickets/ticket.ts";
import { doneTicketIds, formatWaiting, waitingOn } from "./waiting.ts";
import { readTurns } from "../config/turn-budget.ts";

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

export type TicketStage = "build" | "gate" | "review" | "blocked" | "ready" | "queued";

/** Unified Ticket record for card rendering and the full-screen Inspector. */
export type BoardTicket = {
  id: string;
  stage: TicketStage;
  title: string;
  project: string;
  role: string;
  playbook: string;
  door: string;
  where: "local" | "cloud";
  attempt: number;
  attempts: number;
  turns: number;
  turnStop: number;
  minutes?: number;
  minutesStop?: number;
  pushes?: number;
  sinceLastPush?: number;
  pr?: string;
  reason?: string;
};

/** Inspector payload for the selected Ticket. */
export type InspectorData = {
  id: string;
  logTail: string[];
  commits: string[];
  meta: { title: string; project: string; role: string; playbook: string; door: string; where: string; stage: TicketStage; seam?: string };
};

/** One recent outcome entry for the Factory Feed. */
export type OutcomeEntry = { at: string; ticket: string; project: string; state: string; pr?: string };

export type BoardData = {
  runner: { live: boolean; slots: number; used: number; cloudSlots: number; cloudUsed: number; watching?: { intervalSeconds: number; nextPollAt: string } };
  running: RunningTicket[];
  queue: QueueEntry[];
  ready: Array<{ id: string; pr: string }>;
  blocked: Array<{ id: string; reason: string }>;
  /** Requests not done, the ones Tickets found, how many of those were found by a Ticket that ended today, and how many of these were urgent. */
  requests: { queued: number; foundToday: number; urgent: number };
  tickets: BoardTicket[];
  outcomes: OutcomeEntry[];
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

/** Read a Ticket's front-matter metadata if its file exists; empty strings when missing. */
function ticketMeta(item: Item | undefined): { project: string; role: string; playbook: string; door: string; where: "local" | "cloud" } {
  const body = item?.body ?? "";
  const header = body === "" ? "" : readTicket(resolve(HOME_ROOT, body));
  if (typeof header === "string") return { project: "", role: "", playbook: "", door: "", where: "local" };
  return { project: header.project, role: header.role ?? "", playbook: header.playbook ?? "", door: header.door, where: header.where };
}

/** A Ticket in flight: its Role from the Ticket file its Backlog entry names, its Attempt and its turns. */
function runningTicket(id: string, items: Item[]): RunningTicket {
  const config = readConfig();
  const { attempts, turns, cloud } = typeof config === "string" ? DEFAULT_CONFIG : config;
  const meta = ticketMeta(items.find((it) => it.id === id));
  const attempt = Math.max(1, lastAttempt(id));
  const dir = join(stateDir(), "runs", id, `attempt-${attempt}`);
  const base = { id, role: meta.role, attempt, attempts, turns: readTurns(join(dir, "state")).used, turnStop: stopFor(turns.stop, 0), where: meta.where };
  return meta.where === "cloud" ? { ...base, ...cloudProgress(dir, cloud.minutes) } : base;
}

/** Infer whether an in-flight Ticket is in `build`, `gate`, or `review`. */
function inferRunningStage(id: string, queueIds: Set<string>): "build" | "gate" | "review" {
  if (queueIds.has(id)) return "gate";
  const runDir = join(stateDir(), "runs", id);
  if (existsSync(join(runDir, "review-2")) || existsSync(join(runDir, "review-1"))) return "review";
  return "build";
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

/** Load live log tail, up to 5 commits, and Ticket meta for the full-screen Inspector. */
export function loadInspector(ticket: BoardTicket): InspectorData {
  const runDir = join(stateDir(), "runs", ticket.id);
  const attempt = Math.max(1, lastAttempt(ticket.id));
  const candidates = [
    join(runDir, "review-2", "worker.log"),
    join(runDir, "review-1", "worker.log"),
    join(runDir, `attempt-${attempt}`, ticket.where === "cloud" ? "screen.txt" : "worker.log"),
    join(runDir, `attempt-${attempt}`, "worker.log"),
  ];
  let logTail: string[] = [];
  for (const file of candidates) {
    try {
      const lines = readFileSync(file, "utf8").trimEnd().split("\n").filter((l) => l.trim() !== "");
      if (lines.length > 0) {
        logTail = lines.slice(-8);
        break;
      }
    } catch {
      continue;
    }
  }
  let commits: string[] = [];
  try {
    const projectsDir = process.env.GUILD_PROJECTS_DIR || join(HOME_ROOT, "projects");
    const copyDir = join(projectsDir, `${ticket.project}--${ticket.id}`);
    const r = gitSync(copyDir, trustedGitDir(copyDir), ["log", "-n", "5", "--oneline", "--no-decorate"]);
    if (r.status === 0 && r.stdout.trim() !== "") commits = r.stdout.trimEnd().split("\n").slice(0, 5);
  } catch {
    commits = [];
  }
  return {
    id: ticket.id,
    logTail,
    commits,
    meta: { title: ticket.title, project: ticket.project, role: ticket.role, playbook: ticket.playbook, door: ticket.door, where: ticket.where, stage: ticket.stage },
  };
}

/** Everything the board shows, read now. */
export function gatherBoard(): BoardData {
  const items = listItems();
  const live = liveRunner();
  const config = readConfig();
  const { holder, waiting } = verifierQueue();
  const queue: QueueEntry[] = [...(holder ? [{ id: holder.ticket, holding: true }] : []), ...waiting.map((id) => ({ id, holding: false }))];
  const queueIds = new Set(queue.map((q) => q.id));
  const allOutcomes = readOutcomes();
  const readyToday = new Set(allOutcomes.filter((o) => o.state === "ready" && isToday(o.at)).map((o) => String(o.ticket)));
  const ticketItems = items.filter((it) => it.kind === "ticket");
  const running = (live?.inFlight ?? []).map((id) => runningTicket(id, items));
  const cloudUsed = running.filter((r) => r.where === "cloud").length;
  const { workers, cloud, attempts, turns } = typeof config === "string" ? DEFAULT_CONFIG : config;
  const ready = ticketItems.filter((it) => it.state === "ready" && readyToday.has(it.id)).map((it) => ({ id: it.id, pr: prOf(it)?.replace(/^.*\/pull\//, "PR #") ?? it.reason }));
  const blocked = ticketItems.filter((it) => it.state === "blocked").map((it) => ({ id: it.id, reason: it.reason.split("\n")[0] }));
  const runningIds = new Set(running.map((r) => r.id));
  const toCard = (it: Item | undefined, id: string, stage: TicketStage, extra: Partial<BoardTicket>): BoardTicket => {
    const meta = ticketMeta(it);
    return { id, stage, title: it?.title ?? id, ...meta, attempt: 1, attempts, turns: 0, turnStop: stopFor(turns.stop, 0), ...extra };
  };
  const doneIds = doneTicketIds(items);
  const tickets: BoardTicket[] = [
    ...running.map((r) => toCard(ticketItems.find((it) => it.id === r.id), r.id, inferRunningStage(r.id, queueIds), { ...r })),
    ...blocked.map((b) => toCard(ticketItems.find((it) => it.id === b.id), b.id, "blocked", { reason: b.reason })),
    ...ready.map((r) => toCard(ticketItems.find((it) => it.id === r.id), r.id, "ready", { pr: r.pr })),
    ...ticketItems.filter((it) => it.state === "queued" && !runningIds.has(it.id)).map((it) => {
      const wait = formatWaiting(waitingOn(it, doneIds), items);
      return toCard(it, it.id, "queued", wait ? { reason: wait } : {});
    }),
  ];
  const outcomes: OutcomeEntry[] = allOutcomes.slice(-4).map((o) => ({
    at: typeof o.at === "string" ? o.at : "",
    ticket: typeof o.ticket === "string" ? o.ticket : "",
    project: typeof o.project === "string" ? o.project : "",
    state: typeof o.state === "string" ? o.state : "",
    ...(typeof o.pr === "string" ? { pr: o.pr } : {}),
  }));
  return {
    runner: { live: live !== undefined, slots: workers, used: running.length - cloudUsed, cloudSlots: cloud.workers, cloudUsed, ...(live?.watching ? { watching: live.watching } : {}) },
    running,
    queue,
    ready,
    blocked,
    requests: requestCounts(items),
    tickets,
    outcomes,
  };
}
