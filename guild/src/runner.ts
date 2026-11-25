/**
 * `guild run [<ticket-id>]` (ADR 0002, ADR 0007; docs/tickets/day-3 ticket 03): the Runner.
 * It works each queued Ticket in Backlog order, one at a time, re-reading the queue after
 * each one so Tickets queued meanwhile are picked up (or only the one named): a worktree
 * and branch from the Project's main, the Project's setup command, the Worker hooks, the
 * Adapter (a Worker), then the Gate: the scope and lint check, then the Project's ./verify.
 * A Ticket that passes is held as Gate passed; any other end is Blocked. A Ticket left in
 * flight by a Runner that stopped is Blocked when the next `guild run` starts.
 */
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { writeAgyWorkerHooks } from "../../adapters/agy/install.ts";
import { InstallLog } from "../../adapters/install-log.ts";
import type { Command } from "./cli.ts";
import { BLOCKED_HOLD, PASSED_HOLD, type Item } from "./backlog.ts";
import { holdTicket, inFlightTickets, queuedTickets, startTicket } from "./tickets.ts";
import { judgeCheckout } from "./gate.ts";
import { HOME_ROOT } from "./home-root.ts";
import { appendOutcome, attemptDir, liveRunner, removeRunnerLive, writeRunnerLive, writeVerifyLog, writeWorkerLog, type RunnerLive } from "./runner-state.ts";
import { addWorktree, branchExists, exec, howItEnded, inheritedEnv, mainCommit, runSetup } from "./runner-steps.ts";
import { readTicket, type TicketHeader } from "./ticket.ts";

/** The note a Ticket that passed the Gate is held with, until the Reviewer and PRs exist (Day 4). */
const PASSED_NOTE = "Gate passed; Reviewer and PR come on Day 4";

/** The reason a Ticket left in flight by a stopped Runner is Blocked with. */
const STOPPED_REASON = "the Runner stopped while this Ticket was in flight; its worktree and branch are kept";

/** How one Ticket ended: its state, the reason, and every Verifier exit code it got. */
type Finish = { state: "held" | "blocked"; reason: string; verifierExits: number[] };

/** The Ticket's role and model, once its file is read (empty when it never was). */
type Seen = { role: string; model: string };

const blocked = (reason: string, verifierExits: number[] = []): Finish => ({ state: "blocked", reason, verifierExits });

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** $GUILD_PROJECTS_DIR, else the Home's projects/. */
function projectsDir(): string {
  return resolve(process.env.GUILD_PROJECTS_DIR || join(HOME_ROOT, "projects"));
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

/** One Ticket from start to finish: the worktree, the Worker, the Gate. Says each step as it goes. */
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

  const workerState = join(attemptDir(id), "state");
  mkdirSync(workerState, { recursive: true });
  const worker = exec(adapter, [], worktree, {
    ...inheritedEnv(),
    GUILD_ROLE: header.role,
    GUILD_TICKET: id,
    GUILD_BASE: base,
    GUILD_PROJECT_DIR: worktree,
    GUILD_TICKET_FILE: ticketFile,
    GUILD_MODEL: header.model,
    GUILD_PLAYBOOK: header.playbook,
    GUILD_STATE: workerState,
  });
  writeWorkerLog(id, worker.output);
  if (worker.error !== undefined) return blocked(`the Adapter could not start: ${worker.error}`);
  say(`Worker ${worker.status !== null ? `exited ${worker.status}` : `ended by ${worker.signal}`}`);

  const verdict = judgeCheckout({ ticket: id, role: header.role, projectDir: worktree, base });
  if (verdict.status === "refused" || verdict.status === "not checked") return blocked(verdict.reason);

  const verifier = join(worktree, "verify");
  if (!existsSync(verifier)) return blocked("the Project has no ./verify");
  const evidence = join(evidenceDir(), id);
  mkdirSync(evidence, { recursive: true });
  const verified = exec(verifier, [], worktree, { ...inheritedEnv(), VERIFY_BASE: base, VERIFY_EVIDENCE_DIR: `${evidence}/` });
  writeVerifyLog(evidence, verified.output);
  say(`Verifier ${howItEnded(verified)}`);
  const verifierExits = [verified.status ?? -1];
  if (verified.status !== 0) return { ...blocked(`Verifier ${howItEnded(verified)}`), verifierExits };
  return { state: "held", reason: PASSED_NOTE, verifierExits };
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
      attempts: 1,
      verifierExits: finish.verifierExits,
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
