/**
 * One Ticket's run (day-3 tickets 03, 04, 07; day-4 ticket 10): its Issue rewritten when the Ticket file changed since (delivery/issue.ts),
 * the Ticket's copy (a clone of the Master's copy, branch from origin/main or main; ticket 16), the Project's setup (gate/setup.ts runSetup),
 * then Attempts (up to config.attempts): a fresh Worker on the same copy (runner/worker.ts). In `ci-first` mode when GitHub Actions workflows
 * and an `origin` remote exist, the PR is opened immediately with `pendingCiReview: true` so normal GitHub CI runs before local review;
 * otherwise it runs the Gate (gate/run.ts) and, once it passes, the Reviewer (runner/review.ts). A Ticket that passes both is delivered
 * (delivery/index.ts: pushed, a PR opened, the copy deleted: Ready), or held when its Project has no origin; a failed Attempt starts the next
 * with the Gate report, a must-fix review starts one with the list; any other end is Blocked. Its outcome line and Backlog hold are written
 * at the end (runner/lifecycle.ts).
 */
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import type { Item } from "../tickets/backlog.ts";
import { configFile, type AdapterName, type ReviewMode } from "../config/config.ts";
import { projectsDir } from "../tickets/copies.ts";
import { deliver, type DeliveryInput } from "../delivery/index.ts";
import { originUrl } from "../delivery/git.ts";
import { copyChanges } from "../tickets/copy-changes.ts";
import { commentIssueMustFix, refreshIssue } from "../delivery/issue.ts";
import { errorMessage } from "../config/errors.ts";
import { fileFound, foundContext, tallyEnd, type FoundContext, type RunTally } from "../tickets/found.ts";
import { baseLint, baseServers } from "../gate/base-config.ts";
import { failureLine, gateReport, planningMiss, runGate, VERIFIER_STEP, type Failure } from "../gate/run.ts";
import { runSetup } from "../gate/setup.ts";
import { trustedGitDir } from "../sandbox/git-safe.ts";
import { HOME_ROOT } from "../config/home-root.ts";
import { installStoreBinds } from "../config/installs.ts";
import { interrupted, STOPPED_REASON } from "../sandbox/process-group.ts";
import { readTicket, type TicketHeader } from "../tickets/ticket.ts";
import { startTicket } from "../tickets/tickets.ts";
import { raiseAlarmIfChanged, type Alarm } from "./alarm.ts";
import { cloudBadges, cloudStopReason, CLOUD_STOP_EXITS, pullCloudBranch } from "./cloud.ts";
import { afterWorker, beforeWorker, beginAttempt, newStopPlan, stopOf, tooBigReason, turnEnv, type StopPlan } from "./hard-stop.ts";
import { ticketHomes } from "./home.ts";
import { blocked, markStarted, recordEnd, type Finish, type Seen } from "./lifecycle.ts";
import { type CiFailure } from "./ci-watch.ts";
import { prepareCopy } from "./prepare.ts";
import { newReview, prSummaryOf, reviewAttempt, writeMustFix, type ReviewState } from "./review.ts";
import { attemptDir, consumeRetryMustFix, readCiWatch, removeDeliveryLeftovers, removeRunnerPath, writeCiWatch, writeGateReport, writeRunnerLive, type AttemptRecord, type RunnerLive } from "./state.ts";
import { commitCopyBoxed, inheritedEnv } from "./steps.ts";
import { hideHooks, loginDir, runBoxedWorker, writeHooks } from "./worker.ts";

/** Added to a Blocked reason when every Attempt was a planning miss (red-on-base, or the Verifier after the Seam tests passed). */
const PLANNING_FLAG = "; likely a planning mistake: check the Seam";

/** What one Ticket's run needs from the Runner: the Adapter, the Attempts per Ticket, the live state the Verifier queue lists waiting Tickets in, the run's tally and its fingerprint alarm. */
export type RunOptions = { adapter: string; adapterName: AdapterName; reviewerAdapter: string; reviewerAdapterName: AdapterName; cloudAdapter: string; cloudMinutes: number; attempts: number; reviewerModel: string; reviewerFastModel: string; reviewMode?: ReviewMode; live: RunnerLive; tally: RunTally; alarm: Alarm };

/** True when `dir/.github/workflows` exists and contains at least one `.yml` or `.yaml` workflow file. */
function hasGithubCiWorkflows(dir: string): boolean {
  const wfDir = join(dir, ".github", "workflows");
  if (!existsSync(wfDir)) return false;
  try {
    return readdirSync(wfDir).some((name) => name.endsWith(".yml") || name.endsWith(".yaml"));
  } catch {
    return false;
  }
}

/** How a passed Ticket ended: Blocked (with the Attempt's end), held (no PR possible) or Ready (the PR's link). */
type Handed = { kind: "blocked"; reason: string; end: string } | { kind: "held"; reason: string } | { kind: "ready"; pr: string };

/** Deliver one passed Ticket; its copy is deleted only once its PR is open. */
async function handOver(input: DeliveryInput, alarm: Alarm): Promise<Handed> {
  const raised = raiseAlarmIfChanged(alarm, input.ticket, input.say, "before the PR was opened");
  if (raised !== undefined) return { kind: "blocked", reason: raised, end: "alarm" };
  const delivery = await deliver(input);
  if (delivery.kind === "blocked") return { kind: "blocked", reason: delivery.reason, end: "delivery blocked" };
  if (delivery.kind === "ready") removeRunnerPath(input.copy);
  return delivery;
}

/** What an Attempt's environment is made from. */
type AttemptInputs = { header: TicketHeader; id: string; base: string; copy: string; ticketFile: string; dir: string; attempt: number; plan: StopPlan; servers?: string; lint?: string; mustFix?: string[]; failure?: Failure };

/** The Worker's environment for one Attempt; writes the must-fix list and Gate report it points at. */
function attemptEnv(a: AttemptInputs): NodeJS.ProcessEnv {
  const store = installStoreBinds(a.header.project, a.copy);
  const env: NodeJS.ProcessEnv = {
    ...inheritedEnv(),
    ...(store?.env ?? {}),
    GUILD_ROLE: a.header.role,
    GUILD_PROJECT: a.header.project,
    GUILD_TICKET: a.id,
    GUILD_BASE: a.base,
    GUILD_PROJECT_DIR: a.copy,
    GUILD_TICKET_FILE: a.ticketFile,
    ...(a.header.model ? { GUILD_MODEL: a.header.model } : {}),
    GUILD_PLAYBOOK: a.header.playbook,
    GUILD_STATE: join(a.dir, "state"),
    GUILD_HOME: HOME_ROOT,
    GUILD_RECORDS: a.dir,
    GUILD_ATTEMPT: String(a.attempt),
    GUILD_CONFIG: configFile(),
    ...turnEnv(a.plan),
    GUILD_LOGIN_DIR: loginDir(),
    ...(store?.binds ? { GUILD_INSTALL_BINDS: JSON.stringify(store.binds) } : {}),
  };
  if (a.servers !== undefined) env.GUILD_SERVERS = a.servers;
  if (a.lint !== undefined) env.GUILD_LINT = a.lint;
  if (a.mustFix) env.GUILD_MUST_FIX = writeMustFix(a.id, a.attempt, a.mustFix);
  if (a.failure) env.GUILD_GATE_REPORT = writeGateReport(a.id, a.attempt, gateReport(a.id, a.attempt - 1, a.failure));
  return env;
}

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
async function work(item: Item, header: TicketHeader, options: RunOptions, say: (line: string) => void, ciFix?: CiFailure): Promise<Finish> {
  const found = foundContext(item.id, header.project, options.tally);
  const review = newReview(item.id, options.reviewerModel, options.reviewerFastModel, header.door);
  let finish: Omit<Finish, "review">;
  try {
    finish = await workTicket(item, header, options, say, found, review, ciFix);
  } finally {
    removeRunnerPath(join(attemptDir(item.id, 1), "..", "cloud-gemini"));
  }
  fileFound(found, say);
  return { ...finish, review: review.log };
}

/** One Ticket's copy, then its Attempts (a Worker, then the Gate each). Says each step as it goes. */
async function workTicket(item: Item, header: TicketHeader, options: RunOptions, say: (line: string) => void, found: FoundContext, review: ReviewState, ciFix?: CiFailure): Promise<Finish> {
  const id = item.id;
  const ticketFile = resolve(HOME_ROOT, item.body);
  const projectDir = join(projectsDir(), header.project);
  if (!existsSync(projectDir)) return blocked(`no Project ${header.project} with a main branch at ${projectDir}`);
  if (trustedGitDir(projectDir) === undefined) return blocked(`${projectDir}/.git is not a folder, so the Project's git folder cannot be told from a planted one`);
  const stale = await refreshIssue(id, ticketFile, projectDir);
  if (stale !== undefined) return blocked(`issue: ${stale}`);
  const copy = join(projectsDir(), `${header.project}--${id}`);
  const prepared = await prepareCopy(projectDir, header, id, copy, ciFix);
  if ("error" in prepared) return blocked(prepared.error);
  const { base, followUp } = prepared;
  say(`copy ${copy} (${prepared.note})`);
  const hidden = hideHooks(copy, options.adapterName)
    ?? (options.reviewerAdapterName !== options.adapterName ? hideHooks(copy, options.reviewerAdapterName) : undefined);
  if (hidden !== undefined) return blocked(`worker hooks: ${hidden}`);

  const homes = ticketHomes(id, header.project);
  const setup = await runSetup(header.project, copy, homes, true);
  if (setup !== undefined) return blocked(`project setup failed: ${setup}`);

  const verifierExits: number[] = [];
  let failure: Failure | undefined;
  const planningMisses: boolean[] = [];
  let mustFix: string[] | undefined = ciFix
    ? [`CI failed on ${ciFix.pr} (${ciFix.headRefOid}):\n${ciFix.failedLogs.slice(0, 4000)}`]
    : consumeRetryMustFix(id);
  let turns = 0;
  const perAttempt: AttemptRecord[] = [];
  const plan = newStopPlan();
  for (let attempt = 1; ; attempt++) {
    say(beginAttempt(attempt, options.attempts));
    const servers = await baseServers(projectDir, base);
    const lint = await baseLint(projectDir, base);
    if (lint.error !== undefined) return blocked(lint.error, verifierExits, attempt - 1, turns, perAttempt);
    if (servers.error !== undefined) return blocked(servers.error, verifierExits, attempt - 1, turns, perAttempt);
    const hooks = writeHooks(copy, options.adapterName);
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
    const res = await runBoxedWorker({
      adapter: header.where === "cloud" ? options.cloudAdapter : options.adapter,
      adapterName: options.adapterName,
      copy,
      dir,
      env,
      ticket: id,
      alarm: options.alarm,
      alarmWhen: "while this Worker ran",
      say,
      afterCleanup: () => removeDeliveryLeftovers(dir),
    });
    const budget = res.budget;
    record.turns = budget.used;
    turns += budget.used;
    found.lastLog = interrupted() ? undefined : res.logFile;
    if (res.kind === "stopped") {
      closeAttempt(record, started, res.end);
      return blocked(res.reason, verifierExits, attempt, turns, perAttempt);
    }
    const { worker } = res;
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
      say(`Worker hit the ${stop}-turn hard stop; running the Gate on what it left`);
    }

    const evidence = join(evidenceDir(), id, `attempt-${attempt}`);
    const useCiFirst = options.reviewMode === "ci-first" && ciFix === undefined && hasGithubCiWorkflows(copy) && originUrl(projectDir) !== undefined;
    if (useCiFirst) {
      if (budget.hardStopped && header.where !== "cloud") {
        const committed = await commitCopyBoxed(copy, attempt, homes);
        if (committed !== undefined) {
          closeAttempt(record, started, "commit failed");
          return blocked(committed, verifierExits, attempt, turns, perAttempt);
        }
      }
      const checked = copyChanges(projectDir, copy, base);
      if (checked !== undefined) {
        review.records.prSummary = prSummaryOf(found.lastLog) || review.records.prSummary;
        const handed = await handOver({ ticket: id, header, ticketFile, projectDir, copy, base, ...(followUp === undefined ? {} : { followUp }), ...(record.checkedCommit === undefined ? {} : { cloudCommit: record.checkedCommit }), attempt, checked, verifierExit: undefined, review: review.records, evidence, records: dir, homes, say }, options.alarm);
        closeAttempt(record, started, handed.kind === "blocked" ? handed.end : handed.kind);
        if (handed.kind === "blocked") return blocked(handed.reason, verifierExits, attempt, turns, perAttempt);
        if (handed.kind === "ready") {
          const watchState = readCiWatch();
          const entry = watchState[handed.pr] ?? { fixCount: 0 };
          entry.pendingCiReview = true;
          watchState[handed.pr] = entry;
          writeCiWatch(watchState);
          say("CI-first mode: opened PR for GitHub CI before local review");
        }
        const ended = { verifierExits, attempts: attempt, turns, perAttempt };
        return handed.kind === "held" ? { state: "held", reason: handed.reason, ...ended } : { state: "ready", reason: handed.pr, pr: handed.pr, ...ended };
      }
    }
    const gate = await runGate(
      { ticket: id, project: header.project, projectDir, homes, lint: lint.command, role: header.role ?? "", copy, base, evidence, records: dir, seamTests: header.seamTests, redOnBase: header.redOnBase && ciFix === undefined, visual: header.visual },
      verifierExits,
      say,
      options.live,
    );
    if (interrupted()) { closeAttempt(record, started, "interrupted"); return blocked(STOPPED_REASON, verifierExits, attempt, turns, perAttempt); }
    if (gate.kind === "passed") {
      if (budget.hardStopped && header.where !== "cloud") {
        const committed = await commitCopyBoxed(copy, attempt, homes);
        if (committed !== undefined) {
          closeAttempt(record, started, "commit failed");
          return blocked(committed, verifierExits, attempt, turns, perAttempt);
        }
      }
      const verdict = await reviewAttempt(review, { adapter: options.reviewerAdapter, adapterName: options.reviewerAdapterName, ticket: id, ticketFile, projectDir, copy, base, attempt, builderLog: found.lastLog, alarm: options.alarm, say });
      if (verdict.kind === "must-fix" || (verdict.kind === "blocked" && verdict.end === "must-fix")) {
        const findings = verdict.kind === "must-fix" ? verdict.findings : (review.records.rounds.at(-1)?.mustFix ?? []);
        const commented = await commentIssueMustFix(projectDir, id, review.round, attempt, findings);
        if ("commented" in commented) say(`posted must-fix list on Issue #${commented.number}`);
        else if ("error" in commented) say(`warning: could not post must-fix list on Issue: ${commented.error}`);
      }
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
export async function runTicket(item: Item, options: RunOptions, ciFix?: CiFailure): Promise<void> {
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
      finish = await work(item, header, options, say, ciFix);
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
    if (ciFix !== undefined) {
      const state = readCiWatch();
      const entry = state[ciFix.pr] ?? { fixCount: 0 };
      if (finish.state === "ready") entry.fixCount += 1;
      entry.lastHandledFailSha = ciFix.headRefOid;
      state[ciFix.pr] = entry;
      writeCiWatch(state);
    }
  } finally {
    live.inFlight = live.inFlight.filter((t) => t !== id);
    writeRunnerLive(live);
  }
  say(`${finish.state} - ${finish.reason}`);
}
