/**
 * The one place that builds a bwrap call (ADR 0008; day-3 ticket 11). A Worker (adapters/agy/worker.ts) and each
 * Gate step that runs Project code (gate-seams.ts, runner-gate.ts) start their program through here, so the rules
 * cannot drift. The root is read-only and /tmp a fresh tmpfs; then the private paths are hidden (the user's ~/.ssh,
 * ~/.gnupg, ~/.aws, ~/.config/gcloud, the agent harness's own state and the like as empty tmpfs folders, ~/.netrc, ~/.npmrc, ~/.pypirc, cargo credentials and ~/.git-credentials as /dev/null; the Home's
 * backlog, cards, state, evidence and projects as tmpfs, its ABOUT_ME.md, .env and .private-words as /dev/null); then
 * the binds: only the listed ones are writable, and a Ticket file or Gate report is read-only, bound after. The
 * Home is $GUILD_BOX_HOME when set (the tests' temp Home), else HOME_ROOT. The box's environment drops secrets
 * (boxEnv). A Project's git common dir is bound writable (commits are written there), but its hooks, config and
 * info, and each worktree's config.worktree, are bound read-only on top of it: git runs or obeys them outside the
 * box. The hooks folder is made empty first (git-guard.ts). The network stays on. The binary is $GUILD_BWRAP, else
 * `bwrap` on PATH. This module writes nothing itself.
 */
import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, readdirSync } from "node:fs";
import { delimiter, join } from "node:path";
import { ensureHooksFolder } from "./git-guard.ts";
import { HOME_ROOT } from "./home-root.ts";

/** A folder or file bound inside the box at the same path, or at `target` when it is given; `gitCommon` marks a Project's git common dir (its read-only guards follow it); `readOnly` binds it read-only, after the writable binds. */
export type Bind = { source: string; target?: string; gitCommon?: boolean; readOnly?: boolean };

/** The reason a sandboxed step blocks when bwrap cannot be found. */
export const BWRAP_MISSING = "bwrap is not installed";

/** The user's folders under $HOME that the box hides as empty tmpfs folders when they exist. */
const USER_DIRS = [".ssh", ".gnupg", ".aws", ".azure", ".config/gcloud", ".config/gh", ".docker", ".kube", ".gemini", ".config/antigravity"];

/** The user's folders a Worker's harness needs to log in, so its box keeps them (read-only through the root): agy's login. Every other box hides them. */
export const WORKER_LOGIN_DIRS = [".config/antigravity"];

/** The user's files under $HOME that the box hides with /dev/null when they exist. */
const USER_FILES = [".netrc", ".git-credentials", ".npmrc", ".pypirc", ".cargo/credentials", ".cargo/credentials.toml"];

/** The Home's folders the box hides as tmpfs when they exist: the Backlog, cards, state, Evidence and Projects. */
const HOME_DIRS = ["backlog", "cards", "state", "evidence", "projects"];

/** The Home's private files the box hides with /dev/null when they exist. */
const HOME_FILES = ["ABOUT_ME.md", ".env", ".private-words"];

/** Environment names that are secrets or agent sockets: the box never gets them (boxEnv). */
const SECRET_NAME = /TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|API_KEY|PRIVATE_KEY|ACCESS_KEY|(^|_)(KEY|DSN)($|_)|DATABASE_URL|CONNECTION_STRING/i;

/** Environment name prefixes of cloud and forge credentials. */
const SECRET_PREFIX = /^(AWS_|GH_|GITHUB_)/i;

/** Environment names of agent and keyring sockets, and the GnuPG home. */
const SECRET_EXACT = new Set(["SSH_AUTH_SOCK", "SSH_AGENT_PID", "GPG_AGENT_INFO", "GNUPGHOME"]);

/** Whether `file` is an executable file. */
function executable(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);
    return existsSync(file);
  } catch {
    return false;
  }
}

/** The file `name` on PATH, or undefined when no PATH folder holds it as an executable. */
export function onPath(name: string): string | undefined {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (dir !== "" && executable(join(dir, name))) return join(dir, name);
  }
  return undefined;
}

/** The bwrap binary: $GUILD_BWRAP when set (it must exist), else `bwrap` on PATH; undefined when neither. */
export function bwrapBinary(): string | undefined {
  const configured = process.env.GUILD_BWRAP;
  if (configured !== undefined && configured !== "") return executable(configured) ? configured : undefined;
  return onPath("bwrap");
}

/** The Project's git common dir, where a worktree's commits are written (absolute), or undefined when `dir` is no git checkout. */
export function gitCommonDir(dir: string): string | undefined {
  const r = spawnSync("git", ["-C", dir, "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : undefined;
}

/** The paths under a git common dir that stay read-only in the box: its hooks, config and info that exist, and each worktree's config.worktree that exists. */
export function gitGuardPaths(common: string): string[] {
  const paths = ["hooks", "config", "info"].map((name) => join(common, name)).filter((path) => existsSync(path));
  const worktrees = join(common, "worktrees");
  for (const name of existsSync(worktrees) ? readdirSync(worktrees) : []) {
    const file = join(worktrees, name, "config.worktree");
    if (existsSync(file)) paths.push(file);
  }
  return paths;
}

/** The writable bind of a Project's git common dir: its hooks folder made first, then marked so the box adds the read-only guards. */
export function gitCommonBind(common: string): Bind {
  ensureHooksFolder(common);
  return { source: common, gitCommon: true };
}

/**
 * The options every box starts with: its own PID namespace (so every process the step started, in any session or group, ends
 * with the step: bwrap's first process is the namespace's init), the whole root read-only, /dev, a /proc of that namespace,
 * and a fresh /tmp (ADR 0008).
 */
export const BOX_BASE = ["--unshare-pid", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp"];

/** The box's Home: $GUILD_BOX_HOME when set (a test's temp Home), else the Home repo root. */
export function boxHome(): string {
  const configured = process.env.GUILD_BOX_HOME;
  return configured !== undefined && configured !== "" ? configured : HOME_ROOT;
}

/** The masks for the private paths that exist: an empty tmpfs over each folder, /dev/null over each file, under the user's $HOME and the Home. */
export function maskOptions(userHome: string, home: string, keep: string[] = []): string[] {
  const args: string[] = [];
  const tmpfs = (path: string) => args.push("--tmpfs", path);
  const hide = (path: string) => args.push("--ro-bind", "/dev/null", path);
  if (userHome !== "") {
    for (const dir of USER_DIRS.filter((d) => !keep.includes(d))) if (existsSync(join(userHome, dir))) tmpfs(join(userHome, dir));
    for (const file of USER_FILES) if (existsSync(join(userHome, file))) hide(join(userHome, file));
  }
  for (const dir of HOME_DIRS) if (existsSync(join(home, dir))) tmpfs(join(home, dir));
  for (const file of HOME_FILES) if (existsSync(join(home, file))) hide(join(home, file));
  return args;
}

/** The bwrap options for a box: the base, the masks, each writable bind (with a git common dir's read-only guards right after it), then the read-only binds, the working folder, and die with the parent. */
export function boxOptions(binds: Bind[], cwd: string, keep: string[] = []): string[] {
  const args = [...BOX_BASE, ...maskOptions(process.env.HOME ?? "", boxHome(), keep)];
  for (const bind of binds.filter((b) => b.readOnly !== true)) {
    args.push("--bind", bind.source, bind.target ?? bind.source);
    if (bind.gitCommon === true) for (const path of gitGuardPaths(bind.source)) args.push("--ro-bind", path, path);
  }
  for (const bind of binds.filter((b) => b.readOnly === true)) args.push("--ro-bind", bind.source, bind.target ?? bind.source);
  args.push("--chdir", cwd, "--die-with-parent");
  return args;
}

/** The environment a box gets: `env` without secrets, tokens, credential names, agent sockets and cloud or forge keys (ADR 0008). PATH, HOME, XDG_*, LANG and the GUILD_* badges stay. */
export function boxEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !(SECRET_NAME.test(key) || SECRET_PREFIX.test(key) || SECRET_EXACT.has(key))));
}

/** The binds Project code runs with in one checkout (a worktree or the base checkout): the checkout, and its Project's git common dir (guarded, gitCommonBind). The Gate's steps and ./setup both use them. */
export function projectBinds(checkout: string): Bind[] {
  const common = gitCommonDir(checkout);
  const binds: Bind[] = [{ source: checkout }];
  if (common !== undefined) binds.push(gitCommonBind(common));
  return binds;
}

/** The writable binds a Gate run gets, computed once per Gate run: projectBinds of its worktree (or base checkout, under records), then the Attempt's records folder. */
export function gateBinds(worktree: string, records: string): Bind[] {
  return [...projectBinds(worktree), { source: records }];
}

/** The program, arguments and environment that run `argv` inside the box: bwrap with its options, then the command, with `env` minus its secrets (boxEnv). Callers check bwrapBinary() first; `keep` names user folders left visible (WORKER_LOGIN_DIRS, for a Worker only). */
export function boxedCommand(argv: string[], binds: Bind[], cwd: string, env: NodeJS.ProcessEnv, keep: string[] = []): { file: string; args: string[]; env: NodeJS.ProcessEnv } {
  return { file: bwrapBinary() ?? "bwrap", args: [...boxOptions(binds, cwd, keep), ...argv], env: boxEnv(env) };
}
