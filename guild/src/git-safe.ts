/**
 * The one door for git run OUTSIDE the box, in a checkout boxed code has written to (day-4 ticket 14; ADR 0008). A
 * boxed program can rewrite a worktree's `.git` pointer file, or write into the Project's git common dir
 * (`worktrees/<name>`), so that config git reads later names a program (core.fsmonitor and the like) which git
 * would then run outside the box. Every such git call goes through here, and gets two guards: the checkout's `.git`
 * must be the one git itself wrote (checkoutProblem), and git runs with command-running settings switched off and
 * the user's and the system's config out of the way (safeGitArgs, safeGitEnv). Command-line `-c` settings beat every
 * config file, so a planted file cannot undo them. Nothing here writes.
 */
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";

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

/** The real path of a file's `gitdir:` / `commondir` style single-line content, relative values taken from `base`; undefined when unreadable. */
function pointedAt(file: string, base: string, prefix = ""): string | undefined {
  try {
    const line = readFileSync(file, "utf8").split("\n")[0].trim();
    if (!line.startsWith(prefix)) return undefined;
    const target = line.slice(prefix.length).trim();
    return realpathSync(isAbsolute(target) ? target : resolve(base, target));
  } catch {
    return undefined;
  }
}

/** The worktree entry a linked checkout's `.git` file points at (its real path), or undefined when `.git` is not a readable gitdir: file. */
export function worktreeEntry(checkout: string): string | undefined {
  return pointedAt(join(checkout, ".git"), checkout, "gitdir:");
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
 * Why git must not run in `checkout`, or undefined when its `.git` is the one git wrote. For the main clone `.git` is the
 * Project's own git folder. For a worktree it is a regular file (never a link) `gitdir: <trusted>/worktrees/<name>`, and
 * that entry's `commondir` leads back to `trusted` and its `gitdir` back to this file.
 */
export function checkoutProblem(checkout: string, trusted: string): string | undefined {
  const dotGit = join(checkout, ".git");
  let kind: "file" | "dir" | "other";
  try {
    const stat = lstatSync(dotGit);
    kind = stat.isFile() ? "file" : stat.isDirectory() ? "dir" : "other";
  } catch {
    return `${dotGit} is missing, so git is not run there`;
  }
  const refuse = (why: string) => `${dotGit} ${why}, so git is not run there`;
  if (kind === "dir") return realpathSync(dotGit) === trusted ? undefined : refuse("is not the Project's git folder");
  if (kind === "other") return refuse("is not a regular file");
  const entry = pointedAt(dotGit, checkout, "gitdir:");
  if (entry === undefined) return refuse("does not hold a readable gitdir: line");
  if (dirname(entry) !== join(trusted, "worktrees")) return refuse(`points at ${entry}, outside the Project's worktrees folder`);
  if (pointedAt(join(entry, "commondir"), entry) !== trusted) return refuse("points at a worktree entry whose commondir is not the Project's git folder");
  if (pointedAt(join(entry, "gitdir"), entry) !== realpathSync(dotGit)) return refuse("points at a worktree entry that belongs to another checkout");
  return undefined;
}

/** Git in `checkout`, outside the box: the program, its arguments (guards first) and environment, or why it must not run. `trusted` is undefined only where the caller is itself inside the box (the Worker's own hooks), which skips the .git check but keeps the settings off. */
export function safeGitCommand(checkout: string, trusted: string | undefined, args: string[], env: NodeJS.ProcessEnv = process.env): { file: string; args: string[]; env: NodeJS.ProcessEnv } | { refused: string } {
  const problem = trusted === undefined ? undefined : checkoutProblem(checkout, trusted);
  if (problem !== undefined) return { refused: problem };
  return { file: "git", args: safeGitArgs(args), env: safeGitEnv(env) };
}

/** Run git in `checkout` and wait (stdout and stderr as text); a refused checkout comes back as status 1 with the reason in stderr. */
export function gitSync(checkout: string, trusted: string | undefined, args: string[], maxBuffer?: number): Pick<SpawnSyncReturns<string>, "status" | "stdout" | "stderr"> {
  const command = safeGitCommand(checkout, trusted, args);
  if ("refused" in command) return { status: 1, stdout: "", stderr: command.refused };
  const r = spawnSync(command.file, command.args, { cwd: checkout, env: command.env, encoding: "utf8", maxBuffer });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}
