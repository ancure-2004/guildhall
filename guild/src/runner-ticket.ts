/**
 * One Ticket's run (day-3 tickets 03, 04, 07): the worktree and branch from the Project's main, the
 * Project's setup (runner-steps.ts runSetup), the Worker hooks, then Attempts (up to config.attempts): a fresh Worker on the
 * same worktree, then the Gate (runner-gate.ts). A Ticket that passes is held as Gate passed; a failed
 * Attempt starts the next with the Gate report; any other end is Blocked. Its outcome line and Backlog
 * hold are written at the end (recordEnd). Several of these run at once (runner-pool.ts). A Worker's output
 * streams to its worker.log as it arrives, and the Runner stops a Worker that ignores the hard stop (runner-workers.ts).
 * A change to the Home's machinery or the agy plugin while a Worker runs Blocks its Ticket (runner-alarm.ts).
 */
import { existsSync, mkdirSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { removeAgyState } from "../../adapters/agy/agy-state.ts";
import { writeAgyWorkerHooks } from "../../adapters/agy/install.ts";
import { InstallLog } from "../../adapters/install-log.ts";
import { BLOCKED_HOLD, PASSED_HOLD, type Item } from "./backlog.ts";
import { HOME_ROOT } from "./home-root.ts";
import { startTicket, holdTicket } from "./tickets.ts";
import { enterVerifierQueue } from "./runner-queue.ts";
import { failureLine, gateReport, planningMiss, runGate, VERIFIER_STEP, type Failure } from "./runner-gate.ts";
import { ticketHomes } from "./runner-home.ts";
import { appendLog, appendOutcome, attemptDir, closeLog, openWorkerLog, writeGateReport, writeRunnerLive, type AttemptRecord, type RunnerLive } from "./runner-state.ts";
import { checkoutProblem, trustedGitDir } from "./git-safe.ts";
import { addWorktree, branchExists, inheritedEnv, mainCommit, runSetup } from "./runner-steps.ts";
import { interrupted } from "./process-group.ts";
import { runWorker } from "./runner-workers.ts";
import { baseLint } from "./runner-lint.ts";
import { baseServers } from "./runner-servers.ts";
import { raiseAlarmIfChanged, type Alarm } from "./runner-alarm.ts";
import { errorMessage } from "./errors.ts";
import { readTicket, type TicketHeader } from "./ticket.ts";
import { configFile } from "./config.ts";
import { readTurns, turnBudget } from "./turn-budget.ts";
import { fileFound, foundContext, tallyEnd, type FoundContext, type RunTally } from "./found.ts";

/** The note a Ticket that passed the Gate is held with, until the Reviewer and PRs exist (Day 4). */
const PASSED_NOTE = "Gate passed; Reviewer and PR come on Day 4";

/** The reason a Ticket left in flight by a stopped Runner is Blocked with. */
export const STOPPED_REASON = "the Runner stopped while this Ticket was in flight; its worktree and branch are kept";

/** Added to a Blocked reason when every Attempt was a planning miss (red-on-base, or the Verifier after the Seam tests passed). */
const PLANNING_FLAG = "; likely a planning mistake: check the Seam";

/** How one Ticket ended: its state, the reason, every Verifier exit code in order, the Attempts started, the turns its Workers used, and each Attempt's record (perAttempt). */
export type Finish = { state: "held" | "blocked"; reason: string; verifierExits: number[]; attempts: number; turns: number; perAttempt: AttemptRecord[] };

/** The Ticket's role and model, once its file is read (empty when it never was). */
export type Seen = { role: string; model: string };

/** What one Ticket's run needs from the Runner: the Adapter, the Attempts per Ticket, the live state the Verifier queue lists waiting Tickets in, the run's tally and its fingerprint alarm. */
export type RunOptions = { adapter: string; attempts: number; live: RunnerLive; tally: RunTally; alarm: Alarm };

export const blocked = (reason: string, verifierExits: number[] = [], attempts = 0, turns = 0, perAttempt: AttemptRecord[] = []): Finish => ({ state: "blocked", reason, verifierExits, attempts, turns, perAttempt });

/** How an Attempt ends when the Gate failed it: the step, or "Verifier exit n" for the Verifier. */
function failureEnd(failure: Failure): string {
  return failure.step === VERIFIER_STEP ? `${VERIFIER_STEP} ${failure.reason}` : failure.step;
}

/** Close an Attempt's record: how it ended, and the seconds from its start (`started`, a Date.now()) to now. */
function closeAttempt(record: AttemptRecord, started: number, end: string): void {
  record.end = end;
  record.seconds = Math.round((Date.now() - started) / 1000);
}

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
function writeHooks(worktree: string, trusted: string): string | undefined {
  const log = new InstallLog();
  try {
    writeAgyWorkerHooks({ homeRoot: HOME_ROOT, gitDir: trusted }, worktree, log);
  } catch (err) {
    return errorMessage(err);
  }
  return log.conflicts[0];
}

/** One Ticket from start to finish: its Attempts, then the FOUND items of its last Attempt are filed (found.ts). */
async function work(item: Item, header: TicketHeader, options: RunOptions, say: (line: string) => void): Promise<Finish> {
  const found = foundContext(item.id, header.project, options.tally);
  const finish = await workTicket(item, header, options, say, found);
  fileFound(found, say);
  return finish;
}

/** One Ticket's worktree, then its Attempts (a Worker, then the Gate each). Says each step as it goes. */
async function workTicket(item: Item, header: TicketHeader, options: RunOptions, say: (line: string) => void, found: FoundContext): Promise<Finish> {
  const id = item.id;
  const ticketFile = resolve(HOME_ROOT, item.body);
  const projectDir = join(projectsDir(), header.project);
  const base = existsSync(projectDir) ? await mainCommit(projectDir) : undefined;
  if (base === undefined) return blocked(`no Project ${header.project} with a main branch at ${projectDir}`);
  const worktree = join(projectsDir(), `${header.project}--${id}`);
  const branch = `guild/${id}`;
  if (existsSync(worktree)) return blocked(`worktree ${worktree} already exists`);
  if (await branchExists(projectDir, branch)) return blocked(`branch ${branch} already exists in ${projectDir}`);
  const added = await addWorktree(projectDir, branch, worktree);
  if (added !== undefined) return blocked(added);
  say(`worktree ${worktree}`);

  const trusted = trustedGitDir(projectDir);
  if (trusted === undefined) return blocked(`${projectDir}/.git is not a folder, so the Project's git folder cannot be told from a planted one`);
  const homes = ticketHomes(id);
  const setup = await runSetup(header.project, worktree, trusted, homes);
  if (setup !== undefined) return blocked(`project setup failed: ${setup}`);

  const verifierExits: number[] = [];
  let failure: Failure | undefined;
  const planningMisses: boolean[] = [];
  let turns = 0;
  const perAttempt: AttemptRecord[] = [];
  for (let attempt = 1; ; attempt++) {
    say(`attempt ${attempt} of ${options.attempts}`);
    const tampered = checkoutProblem(worktree, trusted);
    if (tampered !== undefined) return blocked(`${tampered}; no Worker starts`, verifierExits, attempt - 1, turns, perAttempt);
    const servers = await baseServers(projectDir, base);
    const lint = await baseLint(projectDir, base);
    if (lint.error !== undefined) return blocked(lint.error, verifierExits, attempt - 1, turns, perAttempt);
    if (servers.error !== undefined) return blocked(servers.error, verifierExits, attempt - 1, turns, perAttempt);
    const hooks = writeHooks(worktree, trusted);
    if (hooks !== undefined) return blocked(`worker hooks: ${hooks}`, verifierExits, attempt - 1, turns, perAttempt);
    const dir = attemptDir(id, attempt);
    const env: NodeJS.ProcessEnv = {
      ...inheritedEnv(),
      GUILD_ROLE: header.role,
      GUILD_TICKET: id,
      GUILD_BASE: base,
      GUILD_PROJECT_DIR: worktree,
      GUILD_GIT_DIR: trusted,
      GUILD_TICKET_FILE: ticketFile,
      GUILD_MODEL: header.model,
      GUILD_PLAYBOOK: header.playbook,
      GUILD_STATE: join(dir, "state"),
      GUILD_RECORDS: dir,
      GUILD_ATTEMPT: String(attempt),
      GUILD_CONFIG: configFile(),
    };
    if (servers.env !== undefined) env.GUILD_SERVERS = servers.env;
    if (lint.env !== undefined) env.GUILD_LINT = lint.env;
    if (failure) env.GUILD_GATE_REPORT = writeGateReport(id, attempt, gateReport(id, attempt - 1, failure));
    mkdirSync(join(dir, "state"), { recursive: true });

    const record: AttemptRecord = { attempt, turns: 0, end: "", seconds: 0 };
    perAttempt.push(record);
    const started = Date.now();
    const log = openWorkerLog(id, attempt);
    const worker = await runWorker(options.adapter, worktree, env, join(dir, "state"), (text) => appendLog(log, text)).finally(() => closeLog(log));
    removeAgyState(join(dir, "gemini"));
    const budget = readTurns(join(dir, "state"));
    record.turns = budget.used;
    turns += budget.used;
    found.lastLog = interrupted() ? undefined : join(dir, "worker.log");
    const alarm = raiseAlarmIfChanged(options.alarm, id, say, "while this Worker ran");
    if (alarm !== undefined) {
      closeAttempt(record, started, "alarm");
      return blocked(alarm, verifierExits, attempt, turns, perAttempt);
    }
    if (interrupted()) {
      closeAttempt(record, started, "interrupted");
      return blocked(STOPPED_REASON, verifierExits, attempt, turns, perAttempt);
    }
    if (worker.error !== undefined) {
      closeAttempt(record, started, "adapter could not start");
      return blocked(`the Adapter could not start: ${worker.error}`, verifierExits, attempt, turns, perAttempt);
    }
    say(`Worker ${worker.status !== null ? `exited ${worker.status}` : `ended by ${worker.signal}`}`);
    if (budget.hardStopped) {
      closeAttempt(record, started, "hard stop");
      return blocked(`too big, split it: the Worker hit the ${turnBudget().turns.stop}-turn hard stop`, verifierExits, attempt, turns, perAttempt);
    }

    const evidence = join(evidenceDir(), id, `attempt-${attempt}`);
    const gate = await runGate(
      { ticket: id, project: header.project, projectDir, homes, lint: lint.command, role: header.role, worktree, base, evidence, records: dir, seamTests: header.seamTests, redOnBase: header.redOnBase },
      verifierExits,
      say,
      () => enterVerifierQueue(id, options.live),
    );
    if (interrupted()) {
      closeAttempt(record, started, "interrupted");
      return blocked(STOPPED_REASON, verifierExits, attempt, turns, perAttempt);
    }
    if (gate.kind === "passed") {
      closeAttempt(record, started, "held");
      return { state: "held", reason: PASSED_NOTE, verifierExits, attempts: attempt, turns, perAttempt };
    }
    if (gate.kind === "blocked") {
      closeAttempt(record, started, "gate blocked");
      return blocked(gate.reason, verifierExits, attempt, turns, perAttempt);
    }
    failure = gate.failure;
    closeAttempt(record, started, failureEnd(failure));
    planningMisses.push(planningMiss(failure, header.seamTests));
    say(`attempt ${attempt} failed at ${failureLine(failure)}`);
    if (attempt === options.attempts) {
      const flag = planningMisses.every(Boolean) ? PLANNING_FLAG : "";
      return blocked(`${options.attempts} Attempts failed; last: ${failureLine(failure)}; Evidence: ${homePath(evidence)}${flag}`, verifierExits, attempt, turns, perAttempt);
    }
  }
}

/**
 * Record how a Ticket ended: its Backlog hold, then its outcome line. A failed hold is
 * written into the outcome line's reason, and a failed outcome write is reported; neither
 * stops the queue.
 */
export function recordEnd(item: Item, finish: Finish, seen: Seen): void {
  let failure = "";
  try {
    if (finish.state === "held") holdTicket(item.id, PASSED_HOLD, finish.reason);
    else holdTicket(item.id, BLOCKED_HOLD, `Blocked: ${finish.reason}`);
  } catch (err) {
    failure = `; recording the end failed: ${errorMessage(err)}`;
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
      perAttempt: finish.perAttempt,
      state: finish.state,
      reason: finish.reason + failure,
    });
  } catch (err) {
    console.error(`${item.id}: could not write the outcome line: ${errorMessage(err)}`);
  }
}

/**
 * Work one Ticket: start it, run it, record its end. Its id leaves runner.json's in-flight list
 * when it ends, even when recording fails.
 */
export async function runTicket(item: Item, options: RunOptions): Promise<void> {
  const id = item.id;
  const live = options.live;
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
      finish = await work(item, header, options, say);
    }
  } catch (err) {
    finish = blocked(`the Runner failed: ${errorMessage(err)}`);
  }

  /** After an interrupt nothing is recorded: the Ticket stays in flight, and the next guild run Blocks it. */
  if (interrupted()) return;
  const alarm = raiseAlarmIfChanged(options.alarm, id, say, "while this Ticket ran");
  if (alarm !== undefined && finish.state === "held") {
    const last = finish.perAttempt[finish.perAttempt.length - 1];
    if (last !== undefined) last.end = "alarm";
    finish = blocked(alarm, finish.verifierExits, finish.attempts, finish.turns, finish.perAttempt);
  }
  tallyEnd(options.tally, finish.state);
  try {
    recordEnd(item, finish, seen);
  } finally {
    live.inFlight = live.inFlight.filter((t) => t !== id);
    writeRunnerLive(live);
  }
  say(`${finish.state} - ${finish.reason}`);
}
