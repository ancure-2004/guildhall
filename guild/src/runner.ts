/**
 * `guild run [<ticket-id>]` (ADR 0002, ADR 0007; docs/tickets/day-3 ticket 03): the Runner.
 * It works each queued Ticket in Backlog order, one at a time (or only the one named):
 * a worktree and branch from the Project's main, the Project's setup command, the Worker
 * hooks, the Adapter (a Worker), then the Gate: the scope and lint check, then the
 * Project's ./verify. A Ticket that passes is held as Gate passed; any other end is Blocked.
 */
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { writeAgyWorkerHooks } from "../../adapters/agy/install.ts";
import { InstallLog } from "../../adapters/install-log.ts";
import type { Command } from "./cli.ts";
import { holdTicket, queuedTickets, startTicket, type Item } from "./backlog.ts";
import { judgeCheckout } from "./gate.ts";
import { HOME_ROOT } from "./home-root.ts";
import { appendOutcome, attemptDir, removeRunnerLive, writeRunnerLive, writeVerifyLog, writeWorkerLog, type RunnerLive } from "./runner-state.ts";
import { addWorktree, branchExists, exec, howItEnded, mainCommit, runSetup } from "./runner-steps.ts";
import { readTicket } from "./ticket.ts";

/** The note a Ticket that passed the Gate is held with, until the Reviewer and PRs exist (Day 4). */
const PASSED_NOTE = "Gate passed; Reviewer and PR come on Day 4";

/** How one Ticket ended: its state, the reason, and every Verifier exit code it got. */
type Finish = { state: "held" | "blocked"; reason: string; verifierExits: number[] };

/** The Ticket's role and model, once its file is read (empty when it never was). */
type Seen = { role: string; model: string };

const blocked = (reason: string, verifierExits: number[] = []): Finish => ({ state: "blocked", reason, verifierExits });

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
    return err instanceof Error ? err.message : String(err);
  }
  return log.conflicts[0];
}

/** One Ticket from start to finish: the worktree, the Worker, the Gate. Says each step as it goes. */
function work(item: Item, adapter: string, seen: Seen, say: (line: string) => void): Finish {
  const id = item.id;
  const ticketFile = resolve(HOME_ROOT, item.body);
  const header = readTicket(ticketFile);
  if (typeof header === "string") return blocked(header);
  seen.role = header.role;
  seen.model = header.model;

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
    ...process.env,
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
  const verified = exec(verifier, [], worktree, { ...process.env, VERIFY_BASE: base, VERIFY_EVIDENCE_DIR: `${evidence}/` });
  writeVerifyLog(evidence, verified.output);
  say(`Verifier ${howItEnded(verified)}`);
  const verifierExits = [verified.status ?? -1];
  if (verified.status !== 0) return { ...blocked(`Verifier ${howItEnded(verified)}`), verifierExits };
  return { state: "held", reason: PASSED_NOTE, verifierExits };
}

/** Work one Ticket and record its end: the Backlog state, the outcome line, the live state. */
function runTicket(item: Item, adapter: string, live: RunnerLive): void {
  const id = item.id;
  const say = (line: string) => console.log(`${id}: ${line}`);
  const seen: Seen = { role: "", model: "" };
  startTicket(id);
  live.inFlight.push(id);
  writeRunnerLive(live);

  let finish: Finish;
  try {
    finish = work(item, adapter, seen, say);
  } catch (err) {
    finish = blocked(`the Runner failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  live.inFlight = live.inFlight.filter((t) => t !== id);
  writeRunnerLive(live);
  if (finish.state === "held") holdTicket(id, "parked", finish.reason);
  else holdTicket(id, "captain", `Blocked: ${finish.reason}`);
  appendOutcome({
    at: new Date().toISOString(),
    ticket: id,
    project: item.project,
    role: seen.role,
    model: seen.model,
    attempts: 1,
    verifierExits: finish.verifierExits,
    state: finish.state,
    reason: finish.reason,
  });
  say(`${finish.state} - ${finish.reason}`);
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
  const queued = queuedTickets();
  let tickets = queued;
  if (args.length === 1) {
    const one = queued.find((it) => it.id === args[0]);
    if (!one) {
      console.error(`guild run: ${args[0]} is not a queued Ticket (see guild today)`);
      return 1;
    }
    tickets = [one];
  }
  if (tickets.length === 0) {
    console.log("Nothing queued.");
    return 0;
  }

  const live: RunnerLive = { pid: process.pid, startedAt: new Date().toISOString(), inFlight: [] };
  writeRunnerLive(live);
  try {
    for (const item of tickets) runTicket(item, adapter, live);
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
      console.error(`guild run: ${err instanceof Error ? err.message : String(err)}`);
      return 1;
    }
  },
};
