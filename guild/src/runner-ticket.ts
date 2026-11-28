/**
 * One Ticket's run (day-3 tickets 03, 04, 07): its Issue rewritten when the Ticket file changed since (delivery-issue.ts), the Ticket's copy (a clone of the Master's copy, branch from origin/main or main; ticket 16), the
 * Project's setup (runner-steps-setup.ts runSetup), the Worker hooks, then Attempts (up to config.attempts): a fresh Worker on the
 * same copy, then the Gate (runner-gate.ts) and, once it passes, the Reviewer (runner-review.ts). A Ticket that passes both is delivered (delivery.ts: pushed, a PR opened, the copy deleted: Ready), or held when its Project has no origin; a failed
 * Attempt starts the next with the Gate report, a must-fix review starts one with the list; any other end is Blocked. Its outcome line and Backlog
 * hold are written at the end (recordEnd, runner-end.ts); each Attempt's environment comes from runner-attempt-env.ts. Several of these run at once (runner-pool.ts). A Worker's output
 * streams to its worker.log as it arrives, and the Runner stops a Worker that ignores the hard stop (runner-workers.ts).
 * A change to the Home's machinery or the agy plugin while a Worker runs Blocks its Ticket (runner-alarm.ts).
 */
import { existsSync, mkdirSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { removeAgyCopies } from "../../adapters/agy/agy-state.ts";
import type { Item } from "./backlog.ts";
import { HOME_ROOT } from "./home-root.ts";
import { startTicket } from "./tickets.ts";
import { enterVerifierQueue } from "./runner-queue.ts";
import { failureLine, planningMiss, runGate, VERIFIER_STEP, type Failure } from "./runner-gate.ts";
import { ticketHomes } from "./runner-home.ts";
import { markStarted } from "./runner-started.ts";
import { appendLog, removeDeliveryLeftovers, attemptDir, closeLog, openWorkerLog, writeRunnerLive, type AttemptRecord, type RunnerLive } from "./runner-state.ts";
import { trustedGitDir } from "./git-safe.ts";
import { hideHooks, writeHooks } from "./runner-hooks.ts";
import { runSetup } from "./runner-steps-setup.ts";
import { prepareCopy } from "./runner-prepare.ts";
import { interrupted, STOPPED_REASON } from "./process-group.ts";
import { runWorker } from "./runner-workers.ts";
import { loginProblem } from "./runner-login.ts";
import { baseLint } from "./runner-lint.ts";
import { baseServers } from "./runner-servers.ts";
import { raiseAlarmIfChanged, type Alarm } from "./runner-alarm.ts";
import { errorMessage } from "./errors.ts";
import { readTicket, type TicketHeader } from "./ticket.ts";
import { projectsDir } from "./copies.ts";
import { readTurns } from "./turn-budget.ts";
import { afterWorker, beginAttempt, beforeWorker, newStopPlan, stopOf, tooBigReason } from "./runner-hard-stop.ts";
import { attemptEnv } from "./runner-attempt-env.ts";
import { cloudBadges, cloudStopReason, CLOUD_STOP_EXITS } from "./runner-cloud.ts";
import { pullCloudBranch } from "./runner-cloud-pull.ts";
import { blocked, recordEnd, type Finish, type Seen } from "./runner-end.ts";
import { fileFound, foundContext, tallyEnd, type FoundContext, type RunTally } from "./found.ts";
import { handOver } from "./runner-deliver.ts";
import { refreshIssue } from "./delivery-issue.ts";
import { newReview, reviewAttempt, type ReviewState } from "./runner-review.ts";

/** Added to a Blocked reason when every Attempt was a planning miss (red-on-base, or the Verifier after the Seam tests passed). */
const PLANNING_FLAG = "; likely a planning mistake: check the Seam";

/** What one Ticket's run needs from the Runner: the Adapter, the Attempts per Ticket, the live state the Verifier queue lists waiting Tickets in, the run's tally and its fingerprint alarm. */
export type RunOptions = { adapter: string; cloudAdapter: string; cloudMinutes: number; attempts: number; reviewerModel: string; live: RunnerLive; tally: RunTally; alarm: Alarm };

/** How an Attempt ends when the Gate failed it: the step, or "Verifier exit n" for the Verifier. */
function failureEnd(failure: Failure): string {
  return failure.step === VERIFIER_STEP ? `${VERIFIER_STEP} ${failure.reason}` : failure.step;
}

/** Close an Attempt's record: how it ended, and the seconds from its start (`started`, a Date.now()) to now. */
function closeAttempt(record: AttemptRecord, started: number, end: string): void {
  record.end = end;
  record.seconds = Math.round((Date.now() - started) / 1000);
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

/** One Ticket from start to finish: its Attempts and reviews, then the FOUND items of its last Attempt are filed (found.ts). */
async function work(item: Item, header: TicketHeader, options: RunOptions, say: (line: string) => void): Promise<Finish> {
  const found = foundContext(item.id, header.project, options.tally);
  const review = newReview(item.id, options.reviewerModel, header.door);
  const finish = await workTicket(item, header, options, say, found, review);
  fileFound(found, say);
  return { ...finish, review: review.log };
}

/** One Ticket's copy, then its Attempts (a Worker, then the Gate each). Says each step as it goes. */
async function workTicket(item: Item, header: TicketHeader, options: RunOptions, say: (line: string) => void, found: FoundContext, review: ReviewState): Promise<Finish> {
  const id = item.id;
  const ticketFile = resolve(HOME_ROOT, item.body);
  const projectDir = join(projectsDir(), header.project);
  if (!existsSync(projectDir)) return blocked(`no Project ${header.project} with a main branch at ${projectDir}`);
  if (trustedGitDir(projectDir) === undefined) return blocked(`${projectDir}/.git is not a folder, so the Project's git folder cannot be told from a planted one`);
  const stale = await refreshIssue(id, ticketFile, projectDir);
  if (stale !== undefined) return blocked(`issue: ${stale}`);
  const copy = join(projectsDir(), `${header.project}--${id}`);
  const prepared = await prepareCopy(projectDir, header, id, copy);
  if ("error" in prepared) return blocked(prepared.error);
  const { base, followUp } = prepared;
  say(`copy ${copy} (${prepared.note})`);
  const hidden = hideHooks(copy);
  if (hidden !== undefined) return blocked(`worker hooks: ${hidden}`);

  const homes = ticketHomes(id, header.project);
  const setup = await runSetup(header.project, copy, homes, true);
  if (setup !== undefined) return blocked(`project setup failed: ${setup}`);

  const verifierExits: number[] = [];
  let failure: Failure | undefined;
  const planningMisses: boolean[] = [];
  let mustFix: string[] | undefined;
  let turns = 0;
  const perAttempt: AttemptRecord[] = [];
  const plan = newStopPlan();
  for (let attempt = 1; ; attempt++) {
    say(beginAttempt(plan, attempt, options.attempts));
    const servers = await baseServers(projectDir, base);
    const lint = await baseLint(projectDir, base);
    if (lint.error !== undefined) return blocked(lint.error, verifierExits, attempt - 1, turns, perAttempt);
    if (servers.error !== undefined) return blocked(servers.error, verifierExits, attempt - 1, turns, perAttempt);
    const hooks = writeHooks(copy);
    if (hooks !== undefined) return blocked(`worker hooks: ${hooks}`, verifierExits, attempt - 1, turns, perAttempt);
    const dir = attemptDir(id, attempt);
    const env = attemptEnv({ header, id, base, copy, ticketFile, dir, attempt, plan, servers: servers.env, lint: lint.env, mustFix, failure });
    const cloud = header.where === "cloud" ? cloudBadges(id, options.cloudMinutes, projectDir, header.project) : {};
    if ("error" in cloud) return blocked(String(cloud.error), verifierExits, attempt - 1, turns, perAttempt);
    Object.assign(env, cloud);
    mkdirSync(join(dir, "state"), { recursive: true });

    const record: AttemptRecord = { attempt, turns: 0, end: "", seconds: 0 };
    perAttempt.push(record);
    const started = Date.now();
    const stop = stopOf(plan);
    beforeWorker(plan, projectDir, copy, base);
    const log = openWorkerLog(id, attempt);
    const worker = await runWorker(header.where === "cloud" ? options.cloudAdapter : options.adapter, copy, env, join(dir, "state"), (text) => appendLog(log, text)).finally(() => closeLog(log));
    removeAgyCopies(dir);
    removeDeliveryLeftovers(dir);
    const budget = readTurns(join(dir, "state"));
    record.turns = budget.used;
    turns += budget.used;
    found.lastLog = interrupted() ? undefined : join(dir, "worker.log");
    const alarm = raiseAlarmIfChanged(options.alarm, id, say, "while this Worker ran");
    if (alarm !== undefined) { closeAttempt(record, started, "alarm"); return blocked(alarm, verifierExits, attempt, turns, perAttempt); }
    if (interrupted()) {
      closeAttempt(record, started, "interrupted");
      return blocked(STOPPED_REASON, verifierExits, attempt, turns, perAttempt);
    }
    if (worker.error !== undefined) { closeAttempt(record, started, "adapter could not start"); return blocked(`the Adapter could not start: ${worker.error}`, verifierExits, attempt, turns, perAttempt); }
    const login = loginProblem(worker.status, join(dir, "worker.log"));
    if (login !== undefined) { closeAttempt(record, started, "login"); return blocked(login, verifierExits, attempt, turns, perAttempt); }
    say(`Worker ${worker.status !== null ? `exited ${worker.status}` : `ended by ${worker.signal}`}`);
    if (header.where === "cloud" && CLOUD_STOP_EXITS.has(worker.status)) { closeAttempt(record, started, "cloud stop"); return blocked(`cloud: ${cloudStopReason(dir, worker.status)}`, verifierExits, attempt, turns, perAttempt); }
    if (header.where === "cloud" && worker.status === 0) {
      const pulled = await pullCloudBranch(projectDir, id, copy, dir);
      if ("error" in pulled) { closeAttempt(record, started, "cloud branch"); return blocked(`cloud: ${pulled.error}`, verifierExits, attempt, turns, perAttempt); }
      record.checkedCommit = pulled.commit;
      say(`copy remade at guild/${id} ${pulled.commit.slice(0, 8)}, the commit the Cloud Worker pushed`);
    }
    afterWorker(plan, budget.hardStopped, projectDir, copy, base);
    if (budget.hardStopped) {
      record.hardStop = true;
      const commitNext = plan.next === true && attempt < options.attempts;
      say(`Worker hit the ${stop}-turn hard stop; ${commitNext ? "a commit Attempt follows before the Gate" : "running the Gate on what it left"}`);
      if (commitNext) { closeAttempt(record, started, "hard stop"); continue; }
    }

    const evidence = join(evidenceDir(), id, `attempt-${attempt}`);
    const gate = await runGate(
      { ticket: id, project: header.project, projectDir, homes, lint: lint.command, role: header.role ?? "", copy, base, evidence, records: dir, seamTests: header.seamTests, redOnBase: header.redOnBase, visual: header.visual },
      verifierExits,
      say,
      () => enterVerifierQueue(id, options.live),
    );
    if (interrupted()) { closeAttempt(record, started, "interrupted"); return blocked(STOPPED_REASON, verifierExits, attempt, turns, perAttempt); }
    if (gate.kind === "passed") {
      const verdict = await reviewAttempt(review, { adapter: options.adapter, ticket: id, ticketFile, projectDir, copy, base, attempt, builderLog: found.lastLog, alarm: options.alarm, say });
      if (verdict.kind === "passed") {
        const handed = await handOver({ ticket: id, header, ticketFile, projectDir, copy, base, ...(followUp === undefined ? {} : { followUp }), ...(record.checkedCommit === undefined ? {} : { cloudCommit: record.checkedCommit }), attempt, checked: gate.changes, verifierExit: verifierExits[verifierExits.length - 1], review: review.records, evidence, records: dir, homes, say }, options.alarm);
        closeAttempt(record, started, handed.kind === "blocked" ? handed.end : handed.kind);
        if (handed.kind === "blocked") return blocked(handed.reason, verifierExits, attempt, turns, perAttempt);
        const ended = { verifierExits, attempts: attempt, turns, perAttempt };
        return handed.kind === "held" ? { state: "held", reason: handed.reason, ...ended } : { state: "ready", reason: handed.pr, pr: handed.pr, ...ended };
      }
      if (verdict.kind === "blocked") {
        closeAttempt(record, started, verdict.end);
        return blocked(verdict.reason, verifierExits, attempt, turns, perAttempt);
      }
      closeAttempt(record, started, "must-fix");
      mustFix = verdict.findings;
      failure = undefined;
      say(`attempt ${attempt} passed the Gate; the Reviewer asks for changes`);
      if (attempt === options.attempts) return blocked(`the Reviewer asks for changes and no Attempt left to make them: ${mustFix.join("; ")}`, verifierExits, attempt, turns, perAttempt);
      continue;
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
      if (budget.hardStopped) return blocked(tooBigReason(stop, failureLine(failure), homePath(evidence)), verifierExits, attempt, turns, perAttempt);
      return blocked(`${options.attempts} Attempts failed; last: ${failureLine(failure)}; Evidence: ${homePath(evidence)}${flag}`, verifierExits, attempt, turns, perAttempt);
    }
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
  const seen: Seen = { role: "", model: "", where: "local" };
  /** The start marker comes first: a later Runner tells an ended Ticket from a stranded one by whether an outcome line came after it. */
  markStarted(id);
  startTicket(id);
  live.inFlight.push(id);
  writeRunnerLive(live);

  let finish: Finish;
  try {
    const header = readTicket(resolve(HOME_ROOT, item.body));
    if (typeof header === "string") {
      finish = blocked(header);
    } else {
      seen.role = header.role ?? "";
      seen.model = header.model ?? "";
      seen.where = header.where;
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
    finish = { ...blocked(alarm, finish.verifierExits, finish.attempts, finish.turns, finish.perAttempt), review: finish.review };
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
