#!/usr/bin/env node
/**
 * The agy Cloud Adapter the Runner runs for each Cloud Worker (Day 6 tickets C2-1b, C2-2, C2-3, C3.1, C3.2; ADR 0008, ADR 0010).
 * Starts one Attempt on a Cloud Worker under a pseudo-terminal (`script`) inside the Box, drives terminal startup prompts
 * via cloud-screen.ts, tracks progress via origin polls and checkpoints (cloud-checks.ts), and exits 0 once the Worker says
 * GUILD-DONE and its branch guild/<ticket> is on origin (waiting up to GUILD_CLOUD_GRACE_MS, default 10_000 ms, before
 * stopping any hanging child process group). Stops the Attempt at the time limit (exit 3) or a failed checkpoint (exit 4),
 * and writes records via cloud-records.ts.
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { errorMessage } from "../../guild/src/config/errors.ts";
import { trustedGitDir } from "../../guild/src/sandbox/git-safe.ts";
import { HOME_ROOT } from "../../guild/src/config/home-root.ts";
import { startInteractive } from "../../guild/src/runner/steps-interactive.ts";
import { gitIn } from "../../guild/src/runner/steps.ts";
import { boxBinary, boxMissingMessage, boxPlatform, boxedCommand, type Bind } from "../../guild/src/sandbox/sandbox.ts";
import { makeThrowawayHome, removeThrowawayCopies } from "../shared/throwaway-home.ts";
import { makeAgyState, makeLoginState } from "./agy-state.ts";
import { afterPoll, cloudCheckMs, cloudLimitMs, cloudPollMs, idle, looping, noProgress, otherBranch, startProgress } from "./cloud-checks.ts";
import { readConversationId, saveConversationId, writeDoneRecord, writeFinalMessage, writeProgressRecord, writeScreenRecord, writeStopRecord } from "./cloud-records.ts";
import { cancelThenStop, commandLines, createScreenDriver, finalMessage, lastNonEmptyLines, waitingForInput } from "./cloud-screen.ts";
import { LOGIN_MISSING_EXIT, LOGIN_SCOPE, LOGIN_TOKEN, loginLine, tokenProblem } from "./login.ts";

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
function repoOfOrigin(url: string): string | undefined {
  const cleaned = url.trim().replace(/\.git$/, "").replace(/\/+$/, "");
  const parts = cleaned.split(/[/:]/).filter(Boolean);
  if (parts.length < 2) return undefined;
  const [owner, name] = parts.slice(-2);
  return `${owner}/${name}`;
}

/** The Master's copy's origin URL, or undefined when it cannot be read. */
async function originUrl(projectDir: string): Promise<string | undefined> {
  const r = await gitIn(projectDir, trustedGitDir(projectDir), ["config", "--get", "remote.origin.url"]);
  if (r.status !== 0 || r.error !== undefined || !r.output.trim()) return undefined;
  return r.output.trim();
}

/** Every branch on origin (name without refs/heads/) with its commit sha, from one ls-remote; undefined on failure. */
async function remoteHeads(projectDir: string): Promise<Map<string, string> | undefined> {
  const url = await originUrl(projectDir);
  if (url === undefined) return undefined;
  const r = await gitIn(projectDir, trustedGitDir(projectDir), ["-c", "credential.helper=!gh auth git-credential", "ls-remote", "--heads", "--", url]);
  if (r.status !== 0 || r.error !== undefined) return undefined;
  const heads = new Map<string, string>();
  for (const line of r.output.split("\n")) {
    const [sha, ref] = line.trim().split(/\s+/);
    if (sha && ref?.startsWith("refs/heads/")) heads.set(ref.slice("refs/heads/".length), sha);
  }
  return heads;
}

/** True when `origin/<branch>` tip commit message has `GUILD-DONE` on its own line. */
async function branchHasDoneCommit(dir: string, branch: string): Promise<boolean> {
  if (dir === "") return false;
  const gitDir = trustedGitDir(dir);
  const fetched = await gitIn(dir, gitDir, ["fetch", "origin", branch]);
  if (fetched.status !== 0) return false;
  const log = await gitIn(dir, gitDir, ["log", "-1", "--format=%B", "FETCH_HEAD"]);
  return log.status === 0 && /(?:^|[\r\n])[ \t]*GUILD-DONE[ \t]*(?:[\r\n]|$)/.test(log.output);
}

/** The prompt a Cloud Worker starts with (Role, Playbook, the Issue to read, and on a later Attempt the Gate report). */
function buildPrompt(roleText: string, playbookText: string, issue: string, repo: string, ticket: string, reportText?: string): string {
  const instructions = [
    `Read Issue #${issue} of ${repo} and do what it says.`,
    `Work on branch guild/${ticket} from main. Push after each working step. Push no other branch.`,
    "Start with the Seam test: once it fails for the right reason, commit and push it, within your first 10 minutes.",
    "When finished, push a commit whose message has GUILD-DONE on its own line (e.g. git commit --allow-empty -m \"GUILD-DONE\").",
    "End with your FOUND section, then the line GUILD-DONE.",
  ].join("\n");
  const sections = [roleText.trim(), playbookText.trim(), instructions];
  if (reportText !== undefined && reportText.trim() !== "") sections.push(reportText.trim());
  return sections.join("\n\n");
}

/** Escape an argument for a shell command string. */
function shellQuote(arg: string): string {
  return "'" + arg.replace(/'/g, "'\\''") + "'";
}

/** Unbuffered Python 3 PTY bridge for macOS: avoids BSD `script` EOF/flushing quirks. */
const DARWIN_PTY_PY = `
import os, pty, select, subprocess, sys
master, slave = pty.openpty()
proc = subprocess.Popen(sys.argv[1:], stdin=slave, stdout=slave, stderr=slave, close_fds=True)
os.close(slave)
stdin_fd, stdout_fd = sys.stdin.fileno(), sys.stdout.fileno()
stdin_open = True
while True:
    rlist = [master] + ([stdin_fd] if stdin_open else [])
    readable, _, _ = select.select(rlist, [], [])
    if master in readable:
        try:
            data = os.read(master, 4096)
        except OSError:
            break
        if not data:
            break
        os.write(stdout_fd, data)
    if stdin_fd in readable:
        data = os.read(stdin_fd, 4096)
        if not data:
            stdin_open = False
        else:
            os.write(master, data)
os.close(master)
proc.wait()
sys.exit(proc.returncode if proc.returncode is not None else 1)
`.trim();

/** Build the binds and boxed command for starting agy inside the Box in cloud-cwd. */
function cloudBoxedCommand(records: string, login: string, model: string, prompt: string, cloudProject: string, conversationId?: string) {
  const home = process.env.HOME ?? "";
  const cloudCwd = join(records, "cloud-cwd");
  mkdirSync(cloudCwd, { recursive: true });
  const darwin = boxPlatform() === "darwin";
  const agyArgs = ["agy", "--remote-agent", "--project", cloudProject, "--mode", "auto", "--dangerously-skip-permissions", "--model", model];
  if (conversationId) agyArgs.push("--conversation", conversationId);
  agyArgs.push("--prompt-interactive", prompt);
  const innerCmd = agyArgs.map(shellQuote).join(" ");
  const scriptArgs = process.platform === "darwin" ? ["python3", "-c", DARWIN_PTY_PY, ...agyArgs] : ["script", "-qfc", innerCmd, "/dev/null"];
  if (darwin) {
    const throwawayHome = makeThrowawayHome(records);
    if (!existsSync(join(throwawayHome, ".gemini"))) makeAgyState(join(home, ".gemini"), join(throwawayHome, ".gemini"));
    makeLoginState(login, throwawayHome);
    const boxed = boxedCommand(
      scriptArgs,
      [{ source: cloudCwd }],
      cloudCwd,
      { ...process.env, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1" },
      { home: throwawayHome },
    );
    return { file: boxed.file, args: boxed.args, env: { ...boxed.env, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1" }, cwd: cloudCwd };
  }
  const copy = join(dirname(records), "cloud-gemini");
  const loginCopy = join(records, "agy-login");
  if (!existsSync(copy)) makeAgyState(join(home, ".gemini"), copy);
  makeLoginState(login, loginCopy);
  const scopeSource = join(loginCopy, LOGIN_SCOPE);
  const scopeBinds: Bind[] = existsSync(scopeSource) && existsSync(join(home, ".config", "antigravity"))
    ? [{ source: scopeSource, target: join(home, LOGIN_SCOPE), readOnly: true }]
    : [];
  const binds: Bind[] = [
    { source: copy, target: join(home, ".gemini") },
    { source: join(loginCopy, LOGIN_TOKEN), target: join(home, LOGIN_TOKEN), readOnly: true },
    ...scopeBinds,
    { source: cloudCwd },
  ];
  const boxed = boxedCommand(scriptArgs, binds, cloudCwd, { ...process.env, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1" });
  return { file: boxed.file, args: boxed.args, env: { ...boxed.env, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1" }, cwd: cloudCwd };
}

/** Grace period after GUILD-DONE + origin push before terminating hanging processes (10_000 ms default, or GUILD_CLOUD_GRACE_MS). */
function cloudGraceMs(): number {
  const raw = process.env.GUILD_CLOUD_GRACE_MS;
  if (raw !== undefined && raw !== "") {
    const ms = Number(raw);
    if (Number.isFinite(ms) && ms >= 0) return ms;
  }
  return 10_000;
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

  if ((process.env.HOME ?? "") === "") {
    console.error("agy cloud worker: HOME is not set, so there is no ~/.gemini to copy");
    return 1;
  }
  if (boxBinary() === undefined) {
    console.error(`agy cloud worker: ${boxMissingMessage()}`);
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
    roleText = readFileSync(join(HOME_ROOT, "roles", role ?? "", `${role}.md`), "utf8");
  } catch (err) {
    console.error(`agy cloud worker: could not read role file: ${errorMessage(err)}`);
    return 1;
  }

  let playbookText: string;
  try {
    playbookText = readFileSync(join(HOME_ROOT, "playbooks", `${playbook}.md`), "utf8");
  } catch (err) {
    console.error(`agy cloud worker: could not read playbook file: ${errorMessage(err)}`);
    return 1;
  }

  let reportText: string | undefined;
  let mustFixText: string | undefined;
  const attempt = Number(process.env.GUILD_ATTEMPT ?? "1");
  if (attempt > 1 && process.env.GUILD_GATE_REPORT) {
    try {
      reportText = readFileSync(process.env.GUILD_GATE_REPORT, "utf8");
    } catch (err) {
      console.error(`agy cloud worker: could not read gate report: ${errorMessage(err)}`);
      return 1;
    }
  }
  if (attempt > 1 && process.env.GUILD_MUST_FIX) {
    try {
      mustFixText = readFileSync(process.env.GUILD_MUST_FIX, "utf8");
    } catch (err) {
      console.error(`agy cloud worker: could not read must-fix list: ${errorMessage(err)}`);
      return 1;
    }
  }

  const savedConversation = attempt > 1 ? readConversationId(records ?? "") : undefined;
  const followUp = [reportText?.trim(), mustFixText?.trim()].filter(Boolean).join("\n\n");
  const resumeConversation = savedConversation && followUp ? savedConversation : undefined;
  const prompt = resumeConversation
    ? `${followUp}\n\nEnd with your FOUND section, then the line GUILD-DONE.`
    : buildPrompt(roleText, playbookText, issue ?? "", repo, ticket ?? "", followUp || undefined);
  const limitMs = cloudLimitMs();
  const pollMs = cloudPollMs();
  const checkMs = cloudCheckMs();
  const pollInterval = Number(process.env.GUILD_POLL_INTERVAL_MS) || 5000;
  const graceMs = cloudGraceMs();
  const idleRaw = Number(process.env.GUILD_CLOUD_IDLE_DONE_MS);
  const idleDoneMs = Number.isFinite(idleRaw) && idleRaw >= 0 ? idleRaw : 45_000;

  let headsAtStart = await remoteHeads(projectDir ?? "");
  let latestHeads = headsAtStart ?? new Map<string, string>();
  let progress = startProgress();
  writeProgressRecord(records ?? "", progress);
  const shas: (string | undefined)[] = [headsAtStart?.get(`guild/${ticket}`)];

  let lastStrippedLength = 0;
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
  let consentTimer: NodeJS.Timeout | undefined;
  let graceTimer: NodeJS.Timeout | undefined;
  let stopPromise: Promise<void> | undefined;

  function clearAllTimers(): void {
    if (pollTimer) clearInterval(pollTimer);
    if (checkpointTimer) clearInterval(checkpointTimer);
    if (checkTimer) clearTimeout(checkTimer);
    if (limitTimer) clearTimeout(limitTimer);
    if (consentTimer) clearInterval(consentTimer);
    if (graceTimer) clearTimeout(graceTimer);
    pollTimer = checkpointTimer = checkTimer = limitTimer = consentTimer = graceTimer = undefined;
  }

  try {
    const boxed = cloudBoxedCommand(records ?? "", login ?? "", model ?? "", prompt, cloudProject ?? "", resumeConversation);
    let writePty: (keys: string) => void = () => {};
    const screen = createScreenDriver(
      (keys) => {
        if (!stopped) writePty(keys);
      },
      () => {
        if (checkpointTimer) {
          clearInterval(checkpointTimer);
          checkpointTimer = undefined;
        }
        void pollBranch();
      },
    );
    const proc = startInteractive(boxed.file, boxed.args, {
      cwd: boxed.cwd,
      env: boxed.env,
      onData: (chunk: string) => screen.feed(chunk),
    });
    writePty = (keys) => proc.write(keys);

    limitTimer = setTimeout(() => {
      timedOut = true;
      clearAllTimers();
      void cancelThenStop(proc);
    }, limitMs);

    let startSha: string | undefined;
    let lastCheckedCommit: string | undefined;
    let idlePromptSince: number | undefined;

    function markFinished(commit: string): void {
      finished = true;
      finishedCommit = commit;
      clearAllTimers();
      graceTimer = setTimeout(() => {
        stopPromise = proc.stop();
      }, graceMs);
    }

    async function pollBranch(): Promise<void> {
      if (finished || stopped || timedOut || checkpointStopped) return;
      const commit = (await remoteHeads(projectDir ?? ""))?.get(`guild/${ticket}`);
      if (stopped || timedOut || checkpointStopped) return;
      if (commit !== undefined) {
        markFinished(commit);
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
        if (headsAtStart === undefined) {
          headsAtStart = heads;
          startSha = heads.get(`guild/${ticket}`);
        }
        latestHeads = heads;
        const commit = heads.get(`guild/${ticket}`);
        progress = afterPoll(progress, commit);
        writeProgressRecord(records ?? "", progress);
        writeScreenRecord(records ?? "", screen.stripped());
        if (commit !== undefined && commit !== startSha && commit !== lastCheckedCommit) {
          lastCheckedCommit = commit;
          if (await branchHasDoneCommit(projectDir ?? "", `guild/${ticket}`)) {
            markFinished(commit);
            return true;
          }
        }
      }
      return heads !== undefined;
    }

    async function checkpoint(): Promise<void> {
      if (finished || stopped || timedOut || checkpointStopped || screen.hasDone()) return;
      if (!(await pollProgress())) return;
      if (finished || stopped || timedOut || checkpointStopped || screen.hasDone()) return;
      const branchCommit = latestHeads.get(`guild/${ticket}`);
      shas.push(branchCommit);
      const stripped = screen.stripped();
      const since = stripped.slice(lastStrippedLength);
      const newOutput = since.length > 0;
      lastStrippedLength = stripped.length;
      if (branchCommit !== undefined && branchCommit !== startSha && waitingForInput(stripped) && !newOutput) {
        idlePromptSince ??= Date.now();
        if (Date.now() - idlePromptSince >= idleDoneMs) {
          markFinished(branchCommit);
          return;
        }
      } else {
        idlePromptSince = undefined;
      }
      const reason =
        (headsAtStart === undefined ? undefined : otherBranch(headsAtStart, latestHeads)) ??
        looping(commandLines(since)) ??
        (branchCommit !== undefined ? undefined : idle(newOutput, waitingForInput(stripped), lastNonEmptyLines(stripped))) ??
        noProgress(shas);
      if (reason !== undefined) {
        checkpointStopped = true;
        checkpointReason = reason;
        clearAllTimers();
        await cancelThenStop(proc);
      }
    }

    let polling = false;
    consentTimer = setInterval(() => !stopped && screen.tickConsent(), 500);
    pollTimer = setInterval(() => {
      if (polling) return;
      polling = true;
      void pollProgress().finally(() => { polling = false; });
    }, pollMs);
    checkpointTimer = setInterval(() => void checkpoint(), checkMs);

    const result = await proc.done;
    if (stopPromise) await stopPromise;
    stopped = true;
    clearAllTimers();

    const stripped = screen.stripped();
    writeScreenRecord(records ?? "", stripped);
    if (finished && finishedCommit !== undefined) {
      progress = afterPoll(progress, finishedCommit);
      writeProgressRecord(records ?? "", progress);
      writeDoneRecord(records ?? "", { branch: `guild/${ticket}`, commit: finishedCommit });
      writeFinalMessage(records ?? "", finalMessage(stripped));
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

    console.error(result.error !== undefined ? `agy cloud worker: ${result.error}` : "agy cloud worker: session ended before branch appeared on origin");
    return 1;
  } finally {
    clearAllTimers();
    const cloudGemini = boxPlatform() === "darwin" ? join(records ?? "", "home", ".gemini") : join(dirname(records ?? ""), "cloud-gemini");
    saveConversationId(records ?? "", cloudGemini);
    removeThrowawayCopies(records ?? "");
  }
}

process.exitCode = await main();
