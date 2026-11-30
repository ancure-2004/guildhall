#!/usr/bin/env node
/**
 * The agy Cloud Adapter the Runner runs for each Cloud Worker (Day 6 ticket C2-1b, C2-2, C3.1, C3.2; ADR 0010).
 * Starts one Attempt on a Cloud Worker under a pseudo-terminal (script -qfc) inside bwrap, answers its trust
 * question and terminal background-colour query, tracks progress via origin polls and checkpoints, and exits 0
 * once the Worker says GUILD-DONE and its branch guild/<ticket> is on origin. Stops the session if the time limit
 * is reached (exit 3) or at a failed checkpoint (exit 4), and records screen.txt, cloud-stop.txt,
 * cloud-progress.json and cloud-done.json via cloud-records.ts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { errorMessage } from "../../guild/src/errors.ts";
import { HOME_ROOT } from "../../guild/src/home-root.ts";
import { readBaseFile } from "../../guild/src/gate/base-config.ts";
import { startInteractive } from "../../guild/src/runner-steps-interactive.ts";
import { bwrapBinary, BWRAP_MISSING } from "../../guild/src/sandbox.ts";
import { removeAgyCopies } from "./agy-state.ts";
import { cloudBoxedCommand } from "./cloud-box.ts";
import { afterPoll, cloudCheckMs, cloudLimitMs, cloudPollMs, idle, looping, noProgress, otherBranch, startProgress } from "./cloud-checks.ts";
import { ConsentOptOut } from "./cloud-consent.ts";
import { originUrl, remoteBranchCommit, remoteHeads, repoOfOrigin } from "./cloud-origin.ts";
import { buildPrompt } from "./cloud-prompt.ts";
import { cancelThenStop } from "./cloud-stop.ts";
import { writeDoneRecord, writeFinalMessage, writeProgressRecord, writeScreenRecord, writeStopRecord } from "./cloud-records.ts";
import { COLOR_QUERY_REGEX, commandLines, finalMessage, lastNonEmptyLines, MATCH_WINDOW, MAX_WELCOME_ANSWERS, stripAnsi, waitingForInput, welcomePages } from "./cloud-screen.ts";
import { LOGIN_MISSING_EXIT, loginLine, tokenProblem } from "./login.ts";

/** The value of a badge the Runner sets, or undefined when missing. */
function badge(name: string): string | undefined {
  const value = process.env[name];
  if (value === undefined || value === "") {
    console.error(`agy cloud worker: ${name} is not set (the Runner sets it for each Worker)`);
    return undefined;
  }
  return value;
}

/** The Cloud Worker Adapter: validate badges, login, prompt, run interactive agy in box, answer screen prompts, verify branch on origin. */
async function main(): Promise<number> {
  const role = badge("GUILD_ROLE");
  const ticket = badge("GUILD_TICKET");
  const base = badge("GUILD_BASE");
  const projectDir = badge("GUILD_PROJECT_DIR");
  const model = badge("GUILD_MODEL");
  const playbook = badge("GUILD_PLAYBOOK");
  const login = badge("GUILD_LOGIN_DIR");
  const issue = badge("GUILD_ISSUE");
  const records = badge("GUILD_RECORDS");
  const cloudProject = badge("GUILD_CLOUD_PROJECT");
  if ([role, ticket, base, projectDir, model, playbook, login, issue, records, cloudProject].includes(undefined)) return 1;

  const home = process.env.HOME ?? "";
  if (home === "") {
    console.error("agy cloud worker: HOME is not set, so there is no ~/.gemini to copy");
    return 1;
  }
  if (bwrapBinary() === undefined) {
    console.error(`agy cloud worker: ${BWRAP_MISSING}: install bubblewrap (or set GUILD_BWRAP)`);
    return 1;
  }

  const problem = tokenProblem(login ?? "");
  if (problem !== undefined) {
    console.error(loginLine(login ?? "", problem));
    return LOGIN_MISSING_EXIT;
  }

  const url = await originUrl(projectDir ?? "");
  if (url === undefined) {
    console.error("agy cloud worker: origin URL could not be read");
    return 1;
  }
  const repo = repoOfOrigin(url);
  if (repo === undefined) {
    console.error("agy cloud worker: origin URL has no owner/repo");
    return 1;
  }

  let roleText: string;
  try {
    roleText = readFileSync(join(HOME_ROOT, "roles", `${role}.md`), "utf8");
  } catch (err) {
    console.error(`agy cloud worker: could not read role file: ${errorMessage(err)}`);
    return 1;
  }

  const pb = await readBaseFile(projectDir ?? "", base ?? "", `playbooks/${playbook}.md`, 64 * 1024);
  if (pb.error !== undefined) {
    console.error(`agy cloud worker: ${pb.error}`);
    return 1;
  }
  let playbookText = pb.text;
  if (playbookText === undefined) {
    try {
      playbookText = readFileSync(join(HOME_ROOT, "playbooks", `${playbook}.md`), "utf8");
    } catch (err) {
      console.error(`agy cloud worker: could not read playbook file: ${errorMessage(err)}`);
      return 1;
    }
  }

  let reportText: string | undefined;
  const attempt = Number(process.env.GUILD_ATTEMPT ?? "1");
  if (attempt > 1 && process.env.GUILD_GATE_REPORT) {
    try {
      reportText = readFileSync(process.env.GUILD_GATE_REPORT, "utf8");
    } catch (err) {
      console.error(`agy cloud worker: could not read gate report: ${errorMessage(err)}`);
      return 1;
    }
  }

  const prompt = buildPrompt(roleText, playbookText, issue ?? "", repo, ticket ?? "", reportText);
  const limitMs = cloudLimitMs();
  const pollMs = cloudPollMs();
  const checkMs = cloudCheckMs();
  const pollInterval = Number(process.env.GUILD_POLL_INTERVAL_MS) || 5000;

  let headsAtStart = await remoteHeads(projectDir ?? "");
  let latestHeads = headsAtStart ?? new Map<string, string>();
  let progress = startProgress();
  writeProgressRecord(records ?? "", progress);
  const shas: (string | undefined)[] = [headsAtStart?.get(`guild/${ticket}`)];

  let rawOutput = "";
  let lastStrippedLength = 0;
  let trustAnswered = false;
  let welcomeAnswered = 0;
  const consent = new ConsentOptOut();
  let consentTimer: NodeJS.Timeout | undefined;
  let colorAnswered = false;
  let promptDoneOffset: number | undefined;
  let doneDetected = false;
  let finished = false;
  let finishedCommit: string | undefined;
  let timedOut = false;
  let stopped = false;
  let checkpointStopped = false;
  let checkpointReason: string | undefined;
  let limitTimer: NodeJS.Timeout | undefined;
  let checkTimer: NodeJS.Timeout | undefined;
  let pollTimer: NodeJS.Timeout | undefined;
  let checkpointTimer: NodeJS.Timeout | undefined;

  function clearAllTimers(): void {
    if (pollTimer) clearInterval(pollTimer);
    if (checkpointTimer) clearInterval(checkpointTimer);
    if (checkTimer) clearTimeout(checkTimer);
    if (limitTimer) clearTimeout(limitTimer);
    if (consentTimer) clearInterval(consentTimer);
    pollTimer = checkpointTimer = checkTimer = limitTimer = undefined;
  }

  try {
    const boxed = cloudBoxedCommand(records ?? "", login ?? "", model ?? "", prompt, cloudProject ?? "");
    const proc = startInteractive(boxed.file, boxed.args, {
      cwd: boxed.cwd,
      env: boxed.env,
      onData: (chunk: string) => {
        rawOutput += chunk;
        const strippedWindow = stripAnsi(rawOutput.slice(-MATCH_WINDOW * 2)).slice(-MATCH_WINDOW);

        if (!colorAnswered && COLOR_QUERY_REGEX.test(chunk)) {
          colorAnswered = true;
          proc.write("\x1b]11;rgb:0000/0000/0000\x1b\\");
        }

        const pages = Math.min(welcomePages(strippedWindow), MAX_WELCOME_ANSWERS);
        for (; welcomeAnswered < pages; welcomeAnswered++) proc.write("\r");
        if (!stopped) consent.answer(rawOutput, strippedWindow, (k) => proc.write(k));

        if (!trustAnswered && strippedWindow.includes("Do you trust the contents of this project?")) {
          trustAnswered = true;
          proc.write("\r");
        }

        if (!doneDetected) {
          if (promptDoneOffset === undefined) {
            const idx = rawOutput.indexOf("GUILD-DONE");
            if (idx !== -1) promptDoneOffset = idx;
          }
          if (promptDoneOffset !== undefined) {
            const past = rawOutput.length - promptDoneOffset > MATCH_WINDOW
              ? strippedWindow
              : strippedWindow.slice(strippedWindow.indexOf("GUILD-DONE") + "GUILD-DONE".length);
            if (/(?:^|\r?\n)[ \t]*GUILD-DONE[ \t]*(?:\r?\n|$)/.test(past)) {
              doneDetected = true;
              if (checkpointTimer) {
                clearInterval(checkpointTimer);
                checkpointTimer = undefined;
              }
              void pollBranch();
            }
          }
        }
      },
    });

    limitTimer = setTimeout(() => {
      timedOut = true;
      clearAllTimers();
      void cancelThenStop(proc);
    }, limitMs);

    async function pollBranch(): Promise<void> {
      if (finished || stopped || timedOut || checkpointStopped) return;
      const commit = await remoteBranchCommit(projectDir ?? "", `guild/${ticket}`);
      if (stopped || timedOut || checkpointStopped) return;
      if (commit !== undefined) {
        finished = true;
        finishedCommit = commit;
        clearAllTimers();
        await proc.stop();
        return;
      }
      if (!finished && !stopped && !timedOut && !checkpointStopped) {
        checkTimer = setTimeout(() => void pollBranch(), pollInterval);
      }
    }

    /** One read of origin's heads; false when it failed, which changes nothing (a checkpoint then skips its verdict). */
    async function pollProgress(): Promise<boolean> {
      if (finished || stopped || timedOut || checkpointStopped) return false;
      const heads = await remoteHeads(projectDir ?? "");
      if (finished || stopped || timedOut || checkpointStopped) return false;
      if (heads !== undefined) {
        headsAtStart ??= heads;
        latestHeads = heads;
        const sha = heads.get(`guild/${ticket}`);
        progress = afterPoll(progress, sha);
        writeProgressRecord(records ?? "", progress);
        writeScreenRecord(records ?? "", stripAnsi(rawOutput));
      }
      return heads !== undefined;
    }

    async function checkpoint(): Promise<void> {
      if (finished || stopped || timedOut || checkpointStopped || doneDetected) return;
      if (!(await pollProgress())) return;
      if (finished || stopped || timedOut || checkpointStopped || doneDetected) return;
      shas.push(latestHeads.get(`guild/${ticket}`));
      const stripped = stripAnsi(rawOutput);
      const since = stripped.slice(lastStrippedLength);
      const newOutput = since.length > 0;
      lastStrippedLength = stripped.length;
      const last3 = lastNonEmptyLines(stripped);
      const reason =
        (headsAtStart === undefined ? undefined : otherBranch(headsAtStart, latestHeads)) ??
        looping(commandLines(since)) ??
        idle(newOutput, waitingForInput(stripped), last3) ??
        noProgress(shas);
      if (reason !== undefined) {
        checkpointStopped = true;
        checkpointReason = reason;
        clearAllTimers();
        await cancelThenStop(proc);
      }
    }

    consentTimer = setInterval(() => !stopped && consent.answer(rawOutput, stripAnsi(rawOutput.slice(-MATCH_WINDOW * 2)).slice(-MATCH_WINDOW), (k) => proc.write(k)), 500);
    pollTimer = setInterval(() => void pollProgress(), pollMs);
    checkpointTimer = setInterval(() => void checkpoint(), checkMs);

    const result = await proc.done;
    stopped = true;
    clearAllTimers();

    writeScreenRecord(records ?? "", stripAnsi(rawOutput));
    if (finished && finishedCommit !== undefined) {
      progress = afterPoll(progress, finishedCommit);
      writeProgressRecord(records ?? "", progress);
      writeDoneRecord(records ?? "", { branch: `guild/${ticket}`, commit: finishedCommit });
      writeFinalMessage(records ?? "", finalMessage(stripAnsi(rawOutput)));
      return 0;
    }

    if (checkpointStopped && checkpointReason !== undefined) {
      writeStopRecord(records ?? "", checkpointReason);
      return 4;
    }

    if (timedOut) {
      const span = limitMs % 60_000 === 0 ? `${limitMs / 60_000} min` : `${limitMs} ms`;
      writeStopRecord(records ?? "", `time limit ${span} reached`);
      return 3;
    }

    if (result.error !== undefined) {
      console.error(`agy cloud worker: ${result.error}`);
    } else {
      console.error("agy cloud worker: session ended before branch appeared on origin");
    }
    return 1;
  } finally {
    clearAllTimers();
    removeAgyCopies(records ?? "");
  }
}

process.exitCode = await main();
