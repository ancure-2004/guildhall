/**
 * `guild run [<ticket-id>]` (ADR 0002, ADR 0007; docs/tickets/day-3 tickets 03 and 04): the Runner.
 * It works each queued Ticket in Backlog order, one at a time, re-reading the queue after
 * each one so Tickets queued meanwhile are picked up (or only the one named): a worktree
 * and branch from the Project's main, the Project's setup command, the Worker hooks, then
 * Attempts (up to MAX_ATTEMPTS): a fresh Worker on the same worktree, then the Gate
 * (runner-gate.ts). A Ticket that passes is held as Gate passed; a failed Attempt starts the
 * next with the Gate report; any other end is Blocked. A Ticket left in flight by a Runner
 * that stopped is Blocked when the next `guild run` starts.
 */
import { existsSync, mkdirSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { writeAgyWorkerHooks } from "../../adapters/agy/install.ts";
import { InstallLog } from "../../adapters/install-log.ts";
import type { Command } from "./cli.ts";
import { BLOCKED_HOLD, PASSED_HOLD, type Item } from "./backlog.ts";
import { holdTicket, inFlightTickets, queuedTickets, startTicket } from "./tickets.ts";
import { HOME_ROOT } from "./home-root.ts";
import { configFile } from "./config.ts";
import { readTurns, turnBudget } from "./turn-budget.ts";
import { failureLine, gateReport, planningMiss, runGate, type Failure } from "./runner-gate.ts";
import { appendOutcome, attemptDir, liveRunner, removeRunnerLive, writeGateReport, writeRunnerLive, writeWorkerLog, type RunnerLive } from "./runner-state.ts";
import { addWorktree, branchExists, exec, inheritedEnv, mainCommit, runSetup } from "./runner-steps.ts";
import { readTicket, type TicketHeader } from "./ticket.ts";

/** The note a Ticket that passed the Gate is held with, until the Reviewer and PRs exist (Day 4). */
const PASSED_NOTE = "Gate passed; Reviewer and PR come on Day 4";

/** The reason a Ticket left in flight by a stopped Runner is Blocked with. */
const STOPPED_REASON = "the Runner stopped while this Ticket was in flight; its worktree and branch are kept";

/** Attempts per Ticket (ticket 07 moves it to config). */
const MAX_ATTEMPTS = 3;

/** Added to a Blocked reason when every Attempt was a planning miss (red-on-base, or the Verifier after the Seam tests passed). */
const PLANNING_FLAG = "; likely a planning mistake: check the Seam";

/** How one Ticket ended: its state, the reason, every Verifier exit code in order, the Attempts started, and the turns its Workers used. */
type Finish = { state: "held" | "blocked"; reason: string; verifierExits: number[]; attempts: number; turns: number };

/** The Ticket's role and model, once its file is read (empty when it never was). */
type Seen = { role: string; model: string };

const blocked = (reason: string, verifierExits: number[] = [], attempts = 0, turns = 0): Finish => ({ state: "blocked", reason, verifierExits, attempts, turns });

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** $GUILD_PROJECTS_DIR, else the Home's projects/. */
function projectsDir(): string {
  return resolve(process.env.GUILD_PROJECTS_DIR || join(HOME_ROOT, "projects"));
}

/** A path as the Master reads it: relative to the Home when inside it, else absolute. */
function homePath(path: string): string {
  const rel = relative(HOME_ROOT, path);
  return rel.startsWith("..") || isAbsolute(rel) ? path : rel;
}

/** $GUILD_EVIDENCE, else the Home's evidence/. */
function evidenceDir(): string {
  return resolve(process.env.GUILD_EVIDENCE || join(HOME_ROOT, "evidence"));
}

/** Put the Rails into the worktree; the reason it could not, or undefined. */
function writeHooks(worktree: string): string | undefined {
  const log = new InstallLog();
  try {
    writeAgyWorkerHooks({ homeRoot: HOME_ROOT }, worktree, log);
  } catch (err) {
    return message(err);
  }
  return log.conflicts[0];
}

/** One Ticket from start to finish: the worktree, then its Attempts (a Worker, then the Gate each). Says each step as it goes. */
function work(item: Item, header: TicketHeader, adapter: string, say: (line: string) => void): Finish {
  const id = item.id;
  const ticketFile = resolve(HOME_ROOT, item.body);
  const projectDir = join(projectsDir(), header.project);
  const base = existsSync(projectDir) ? mainCommit(projectDir) : undefined;
  if (base === undefined) return blocked(`no Project ${header.project} with a main branch at ${projectDir}`);
  const worktree = join(projectsDir(), `${header.project}--${id}`);
  const branch = `guild/${id}`;
  if (existsSync(worktree)) return blocked(`worktree ${worktree} already exists`);
  if (branchExists(projectDir, branch)) return blocked(`branch ${branch} already exists in ${projectDir}`);
  const added = addWorktree(projectDir, branch, worktree);
  if (added !== undefined) return blocked(added);
  say(`worktree ${worktree}`);

  const setup = runSetup(header.project, worktree);
  if (setup !== undefined) return blocked(`project setup failed: ${setup}`);
  const hooks = writeHooks(worktree);
  if (hooks !== undefined) return blocked(`worker hooks: ${hooks}`);

  const verifierExits: number[] = [];
  let failure: Failure | undefined;
  const planningMisses: boolean[] = [];
  let turns = 0;
  for (let attempt = 1; ; attempt++) {
    say(`attempt ${attempt} of ${MAX_ATTEMPTS}`);
    const dir = attemptDir(id, attempt);
    const env: NodeJS.ProcessEnv = {
      ...inheritedEnv(),
      GUILD_ROLE: header.role,
      GUILD_TICKET: id,
      GUILD_BASE: base,
      GUILD_PROJECT_DIR: worktree,
      GUILD_TICKET_FILE: ticketFile,
      GUILD_MODEL: header.model,
      GUILD_PLAYBOOK: header.playbook,
      GUILD_STATE: join(dir, "state"),
      GUILD_ATTEMPT: String(attempt),
      GUILD_CONFIG: configFile(),
    };
    if (failure) env.GUILD_GATE_REPORT = writeGateReport(id, attempt, gateReport(id, attempt - 1, failure));
    mkdirSync(join(dir, "state"), { recursive: true });

    const worker = exec(adapter, [], worktree, env);
    writeWorkerLog(id, attempt, worker.output);
    if (worker.error !== undefined) return blocked(`the Adapter could not start: ${worker.error}`, verifierExits, attempt, turns);
    say(`Worker ${worker.status !== null ? `exited ${worker.status}` : `ended by ${worker.signal}`}`);
    const budget = readTurns(join(dir, "state"));
    turns += budget.used;
    if (budget.hardStopped) return blocked(`too big, split it: the Worker hit the ${turnBudget().turns.stop}-turn hard stop`, verifierExits, attempt, turns);

    const evidence = join(evidenceDir(), id, `attempt-${attempt}`);
    const gate = runGate(
      { ticket: id, project: header.project, role: header.role, worktree, base, evidence, records: dir, seamTests: header.seamTests, redOnBase: header.redOnBase },
      verifierExits,
      say,
    );
    if (gate.kind === "passed") return { state: "held", reason: PASSED_NOTE, verifierExits, attempts: attempt, turns };
    if (gate.kind === "blocked") return blocked(gate.reason, verifierExits, attempt, turns);
    failure = gate.failure;
    planningMisses.push(planningMiss(failure, header.seamTests));
    say(`attempt ${attempt} failed at ${failureLine(failure)}`);
    if (attempt === MAX_ATTEMPTS) {
      const flag = planningMisses.every(Boolean) ? PLANNING_FLAG : "";
      return blocked(`${MAX_ATTEMPTS} Attempts failed; last: ${failureLine(failure)}; Evidence: ${homePath(evidence)}${flag}`, verifierExits, attempt, turns);
    }
  }
}

/**
 * Record how a Ticket ended: its Backlog hold, then its outcome line. A failed hold is
 * written into the outcome line's reason, and a failed outcome write is reported; neither
 * stops the queue.
 */
function recordEnd(item: Item, finish: Finish, seen: Seen): void {
  let failure = "";
  try {
    if (finish.state === "held") holdTicket(item.id, PASSED_HOLD, finish.reason);
    else holdTicket(item.id, BLOCKED_HOLD, `Blocked: ${finish.reason}`);
  } catch (err) {
    failure = `; recording the end failed: ${message(err)}`;
  }
  try {
    appendOutcome({
      at: new Date().toISOString(),
      ticket: item.id,
      project: item.project,
      role: seen.role,
      model: seen.model,
      attempts: finish.attempts,
      verifierExits: finish.verifierExits,
      turns: finish.turns,
      state: finish.state,
      reason: finish.reason + failure,
    });
  } catch (err) {
    console.error(`${item.id}: could not write the outcome line: ${message(err)}`);
  }
}

/** Work one Ticket: start it, run it, record its end. The live state follows, even when recording fails. */
function runTicket(item: Item, adapter: string, live: RunnerLive): void {
  const id = item.id;
  const say = (line: string) => console.log(`${id}: ${line}`);
  const seen: Seen = { role: "", model: "" };
  startTicket(id);
  live.inFlight.push(id);
  writeRunnerLive(live);

  let finish: Finish;
  try {
    const header = readTicket(resolve(HOME_ROOT, item.body));
    if (typeof header === "string") {
      finish = blocked(header);
    } else {
      seen.role = header.role;
      seen.model = header.model;
      finish = work(item, header, adapter, say);
    }
  } catch (err) {
    finish = blocked(`the Runner failed: ${message(err)}`);
  }

  try {
    recordEnd(item, finish, seen);
  } finally {
    live.inFlight = live.inFlight.filter((t) => t !== id);
    writeRunnerLive(live);
  }
  say(`${finish.state} - ${finish.reason}`);
}

/** Block each Ticket left in flight by a Runner that stopped (no live Runner now). */
function recoverStranded(): void {
  for (const item of inFlightTickets()) {
    const header = readTicket(resolve(HOME_ROOT, item.body));
    const seen: Seen = typeof header === "string" ? { role: "", model: "" } : { role: header.role, model: header.model };
    console.log(`${item.id}: blocked - ${STOPPED_REASON}`);
    recordEnd(item, blocked(STOPPED_REASON), seen);
  }
}

function runQueued(args: string[]): number {
  if (args.length > 1) {
    console.error("guild run: usage: guild run [<ticket-id>]");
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
  if (liveRunner() === undefined) recoverStranded();
  if (queuedTickets().length === 0) {
    console.log("Nothing queued.");
    return 0;
  }

  const live: RunnerLive = { pid: process.pid, startedAt: new Date().toISOString(), inFlight: [] };
  writeRunnerLive(live);
  const tried = new Set<string>();
  try {
    for (;;) {
      const next = queuedTickets().find((it) => !tried.has(it.id) && (only === undefined || it.id === only));
      if (!next) break;
      tried.add(next.id);
      try {
        runTicket(next, adapter, live);
      } catch (err) {
        console.error(`${next.id}: could not finish: ${message(err)}`);
      }
      if (only !== undefined) break;
    }
  } finally {
    removeRunnerLive();
  }
  return 0;
}

export const runCommand: Command = {
  name: "run",
  usage: "run [<ticket-id>]",
  summary: "Work the queued Tickets (or one) in worktrees: Worker, Gate, Verifier",
  run(args) {
    try {
      return runQueued(args);
    } catch (err) {
      console.error(`guild run: ${message(err)}`);
      return 1;
    }
  },
};
