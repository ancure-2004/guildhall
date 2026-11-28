#!/usr/bin/env node
/**
 * The agy Cloud Adapter the Runner runs for each Cloud Worker (Day 6 ticket C2-1b, C2-2; ADR 0010).
 * Starts one Attempt on a Cloud Worker under a pseudo-terminal (script -qfc) inside bwrap, answers its trust
 * question and terminal background-colour query, and exits 0 once the Worker says GUILD-DONE and its branch
 * guild/<ticket> is on origin. Stops the session if the time limit is reached (exit 3) and records
 * screen.txt, cloud-stop.txt and cloud-done.json via cloud-records.ts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { errorMessage } from "../../guild/src/errors.ts";
import { trustedGitDir } from "../../guild/src/git-safe.ts";
import { HOME_ROOT } from "../../guild/src/home-root.ts";
import { readBaseFile } from "../../guild/src/runner-base-file.ts";
import { gitIn } from "../../guild/src/runner-steps.ts";
import { startInteractive } from "../../guild/src/runner-steps-interactive.ts";
import { bwrapBinary, BWRAP_MISSING } from "../../guild/src/sandbox.ts";
import { removeAgyCopies } from "./agy-state.ts";
import { cloudBoxedCommand } from "./cloud-box.ts";
import { writeDoneRecord, writeScreenRecord, writeStopRecord } from "./cloud-records.ts";
import { LOGIN_MISSING_EXIT, loginLine, tokenProblem } from "./login.ts";

/** Escape byte. */
const ESC = String.fromCharCode(0x1b);

/** Bell byte. */
const BEL = String.fromCharCode(0x07);

/** Matches ANSI escape sequences (CSI and OSC). */
const ANSI_REGEX = new RegExp(String.raw`${ESC}(?:][\s\S]*?(?:${BEL}|${ESC}\\)|\[[0-?]*[ -/]*[@-~]|[@-Z\\-_])`, "g");

/** Matches terminal background-colour query (OSC 11;?). */
const COLOR_QUERY_REGEX = new RegExp(String.raw`${ESC}\]\s*11\s*;\s*\?\s*(?:${BEL}|${ESC}\\)`);

/** Strip ANSI CSI and OSC escape sequences from terminal output. */
export function stripAnsi(text: string): string {
  return text.replace(ANSI_REGEX, "");
}

/** The default Cloud Worker session time limit: 30 minutes. */
export const DEFAULT_CLOUD_LIMIT_MS = 30 * 60_000;

/** Match window for terminal screen checking: 64 KB. */
export const MATCH_WINDOW = 64 * 1024;

/**
 * Determine the Cloud Worker time limit in milliseconds:
 * 30 minutes by default, overridden by GUILD_CLOUD_MINUTES (whole minutes),
 * and overridden by GUILD_CLOUD_LIMIT_MS (tests only).
 */
export function cloudLimitMs(): number {
  const msRaw = process.env.GUILD_CLOUD_LIMIT_MS;
  if (msRaw !== undefined && msRaw !== "") {
    const ms = Number(msRaw);
    if (Number.isFinite(ms) && ms >= 0) return ms;
  }
  const minRaw = process.env.GUILD_CLOUD_MINUTES;
  if (minRaw !== undefined && minRaw !== "") {
    const min = Number(minRaw);
    if (Number.isInteger(min) && min > 0) return min * 60_000;
  }
  return DEFAULT_CLOUD_LIMIT_MS;
}

/** The value of a badge the Runner sets, or undefined when missing. */
function badge(name: string): string | undefined {
  const value = process.env[name];
  if (value === undefined || value === "") {
    console.error(`agy cloud worker: ${name} is not set (the Runner sets it for each Worker)`);
    return undefined;
  }
  return value;
}

/** Parse owner/repo from an origin URL or file path. */
export function repoOfOrigin(url: string): string | undefined {
  const cleaned = url.trim().replace(/\.git$/, "").replace(/\/+$/, "");
  const parts = cleaned.split(/[/:]/).filter(Boolean);
  if (parts.length < 2) return undefined;
  const [owner, name] = parts.slice(-2);
  return `${owner}/${name}`;
}

/** Build the prompt for the Cloud Worker. */
function buildPrompt(roleText: string, playbookText: string, issue: string, repo: string, ticket: string, reportText?: string): string {
  const instructions = [
    `Read Issue #${issue} of ${repo} and do what it says.`,
    `Work on branch guild/${ticket} from main. Push after each working step. Push no other branch.`,
    `End with your FOUND section, then the line GUILD-DONE.`,
  ].join("\n");
  const sections = [roleText.trim(), playbookText.trim(), instructions];
  if (reportText !== undefined && reportText.trim() !== "") {
    sections.push(reportText.trim());
  }
  return sections.join("\n\n");
}

/** Read the commit sha of a branch on origin using git ls-remote through gitIn (as remoteBranchExists does). */
async function remoteBranchCommit(projectDir: string, branch: string): Promise<string | undefined> {
  const urlResult = await gitIn(projectDir, trustedGitDir(projectDir), ["config", "--get", "remote.origin.url"]);
  if (urlResult.status !== 0 || urlResult.error !== undefined || !urlResult.output.trim()) return undefined;
  const r = await gitIn(projectDir, trustedGitDir(projectDir), ["-c", "credential.helper=!gh auth git-credential", "ls-remote", "--heads", "--", urlResult.output.trim(), `refs/heads/${branch}`]);
  if (r.status !== 0 || r.error !== undefined) return undefined;
  for (const line of r.output.split("\n")) {
    const [sha, ref] = line.trim().split(/\s+/);
    if (ref === `refs/heads/${branch}`) return sha;
  }
  return undefined;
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
  if ([role, ticket, base, projectDir, model, playbook, login, issue, records].includes(undefined)) return 1;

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

  const gitResult = await gitIn(projectDir ?? "", trustedGitDir(projectDir ?? ""), ["config", "--get", "remote.origin.url"]);
  if (gitResult.status !== 0 || gitResult.error !== undefined || !gitResult.output.trim()) {
    console.error("agy cloud worker: origin URL could not be read");
    return 1;
  }
  const repo = repoOfOrigin(gitResult.output.trim());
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
  let rawOutput = "";
  let trustAnswered = false;
  let colorAnswered = false;
  let promptDoneOffset: number | undefined;
  let doneDetected = false;
  let finished = false;
  let finishedCommit: string | undefined;
  let timedOut = false;
  let stopped = false;
  let checkTimer: NodeJS.Timeout | undefined;
  const pollInterval = Number(process.env.GUILD_POLL_INTERVAL_MS) || 5000;

  try {
    const boxed = cloudBoxedCommand(records ?? "", login ?? "", model ?? "", prompt);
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

        if (!trustAnswered && strippedWindow.includes("Do you trust the contents of this project?")) {
          trustAnswered = true;
          proc.write("\n");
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
            if (/(?:^|\r?\n)GUILD-DONE(?:\r?\n|$)/.test(past)) {
              doneDetected = true;
              void pollBranch();
            }
          }
        }
      },
    });

    const limitTimer = setTimeout(() => {
      timedOut = true;
      if (checkTimer !== undefined) clearTimeout(checkTimer);
      void proc.stop();
    }, limitMs);

    async function pollBranch(): Promise<void> {
      if (finished || stopped || timedOut) return;
      const commit = await remoteBranchCommit(projectDir ?? "", `guild/${ticket}`);
      if (stopped || timedOut) return;
      if (commit !== undefined) {
        finished = true;
        finishedCommit = commit;
        if (checkTimer !== undefined) clearTimeout(checkTimer);
        clearTimeout(limitTimer);
        await proc.stop();
        return;
      }
      if (!finished && !stopped && !timedOut) {
        checkTimer = setTimeout(() => void pollBranch(), pollInterval);
      }
    }

    const result = await proc.done;
    stopped = true;
    if (checkTimer !== undefined) clearTimeout(checkTimer);
    clearTimeout(limitTimer);

    writeScreenRecord(records ?? "", stripAnsi(rawOutput));

    if (finished && finishedCommit !== undefined) {
      writeDoneRecord(records ?? "", { branch: `guild/${ticket}`, commit: finishedCommit });
      return 0;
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
    removeAgyCopies(records ?? "");
  }
}

process.exitCode = await main();
