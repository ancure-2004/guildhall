/**
 * The one door for git run OUTSIDE the box (day-4 tickets 14 and 16; ADR 0008). Outside the box the Runner runs git only in the
 * Master's copy of a Project, never in a Ticket's copy: a boxed program can rewrite everything in its own copy's `.git` (its
 * config, attributes, hooks, objects, refs), so git run there would obey what the boxed code wrote. Every call through here gets
 * two guards: the checkout's `.git` must be the Project's own git folder (checkoutProblem), and git runs with command-running
 * settings switched off and the user's and the system's config out of the way (safeGitArgs, safeGitEnv). Command-line `-c`
 * settings beat every config file, so a planted file cannot undo them. Nothing here writes.
 */
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { lstatSync, realpathSync } from "node:fs";
import { join } from "node:path";

/** Settings that make git run a program, switched off for every outside-the-box call (the value after the `=`). */
const SWITCHED_OFF = [
  "core.fsmonitor=false",
  "core.hooksPath=/dev/null",
  "core.sshCommand=false",
  "core.gitProxy=false",
  "core.editor=false",
  "core.pager=cat",
  "core.askPass=false",
  "core.alternateRefsCommand=false",
  "credential.helper=",
  "core.useReplaceRefs=false",
  "core.commitGraph=false",
  "gpg.program=false",
];

/** The arguments that go before a git subcommand: each program-running setting switched off. */
export function safeGitArgs(args: string[]): string[] {
  return [...SWITCHED_OFF.flatMap((setting) => ["-c", setting]), ...args];
}

/** `env` for an outside-the-box git call: no system or user config, no prompts, and no program named by the environment. */
export function safeGitEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const clean = Object.fromEntries(Object.entries(env).filter(([key]) => !/^GIT_(EXTERNAL_DIFF|SSH|SSH_COMMAND|PROXY_COMMAND|ASKPASS|PAGER|EDITOR|SEQUENCE_EDITOR|DIR|WORK_TREE|INDEX_FILE|CONFIG_.*)$/.test(key)));
  return { ...clean, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0", GIT_NO_REPLACE_OBJECTS: "1" };
}

/** The Project's real git dir, the one a Project's main clone holds as its `.git` folder; undefined when `projectDir/.git` is not a plain folder. */
export function trustedGitDir(projectDir: string): string | undefined {
  try {
    const dotGit = join(projectDir, ".git");
    return lstatSync(dotGit).isDirectory() ? realpathSync(dotGit) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Why git must not run in `checkout`, or undefined when it may: its `.git` must be a real folder (never a link or a pointer
 * file) and the Project's own git folder `trusted`. Only the Master's copy passes; a Ticket's copy is never a place the Runner runs git in.
 */
export function checkoutProblem(checkout: string, trusted: string): string | undefined {
  const dotGit = join(checkout, ".git");
  let isFolder: boolean;
  try {
    isFolder = lstatSync(dotGit).isDirectory();
  } catch {
    return `${dotGit} is missing, so git is not run there`;
  }
  if (!isFolder) return `${dotGit} is not a folder, so git is not run there`;
  return realpathSync(dotGit) === trusted ? undefined : `${dotGit} is not the Project's git folder, so git is not run there`;
}

/** Git in a trusted repo (e.g. a fresh clone or neutral repo), skipping the `.git` check while keeping safety flags. */
export function gitTrustedRepo(repo: string, args: string[], env: NodeJS.ProcessEnv = process.env): { file: string; args: string[]; env: NodeJS.ProcessEnv } {
  return { file: "git", args: safeGitArgs(args), env: safeGitEnv(env) };
}

/** Git in `copy`, outside the box: verifies `copy/.git` is `trustedGitDir` (non-optional) before returning the command. */
export function gitUntrustedCopy(copy: string, trustedGitDir: string, args: string[], env: NodeJS.ProcessEnv = process.env): { file: string; args: string[]; env: NodeJS.ProcessEnv } | { refused: string } {
  const problem = checkoutProblem(copy, trustedGitDir);
  if (problem !== undefined) return { refused: problem };
  return { file: "git", args: safeGitArgs(args), env: safeGitEnv(env) };
}

/** Run git in `checkout` and wait (stdout and stderr as text); a refused checkout comes back as status 1 with the reason in stderr, and spawn errors are surfaced in `error`. */
export function gitSync(checkout: string, trusted: string | undefined, args: string[], maxBuffer?: number): Pick<SpawnSyncReturns<string>, "status" | "stdout" | "stderr" | "error"> {
  const command = trusted === undefined ? gitTrustedRepo(checkout, args) : gitUntrustedCopy(checkout, trusted, args);
  if ("refused" in command) return { status: 1, stdout: "", stderr: command.refused };
  const r = spawnSync(command.file, command.args, { cwd: checkout, env: command.env, encoding: "utf8", maxBuffer, timeout: 120_000, killSignal: "SIGKILL" });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "", ...(r.error ? { error: r.error } : {}) };
}

/** Initialize a new git repository at `dir` (before `.git` exists). */
export function gitInit(dir: string): Pick<SpawnSyncReturns<string>, "status" | "stdout" | "stderr"> {
  const r = spawnSync("git", safeGitArgs(["init"]), { cwd: dir, env: safeGitEnv(process.env), encoding: "utf8", timeout: 120_000, killSignal: "SIGKILL" });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

/** Clone `source` into `target` (before `target/.git` exists). */
export function gitClone(source: string, target: string): Pick<SpawnSyncReturns<string>, "status" | "stdout" | "stderr"> {
  const r = spawnSync("git", safeGitArgs(["clone", source, target]), { env: safeGitEnv(process.env), encoding: "utf8", timeout: 120_000, killSignal: "SIGKILL" });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}
