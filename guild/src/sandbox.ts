/**
 * The one place that builds a bwrap call (ADR 0008; day-3 ticket 11, day-4 ticket 14). A Worker (adapters/agy/worker.ts)
 * and each Gate step that runs Project code (gate-seams.ts, runner-gate.ts, runner-steps.ts) start their program through
 * here, so the rules cannot drift. The box has its own PID namespace; the root is read-only and /tmp a fresh tmpfs; then
 * the host's session and daemon sockets are hidden (/run/user/<uid>, the docker and system D-Bus sockets); then the private
 * paths (the user's ~/.ssh, ~/.gnupg, credentials, other agents' state and shell histories as empty tmpfs folders or
 * /dev/null; the Home's backlog, cards, state, evidence and projects as tmpfs, its ABOUT_ME.md, .env and .private-words as
 * /dev/null); for a Gate step the whole real $HOME is a tmpfs and HOME is a throwaway folder on disk (`home`); then the
 * binds in the order given, each writable unless marked read-only. A Project's git common dir is bound read-only, and
 * only what one checkout's commits need is writable again: objects, refs, logs and its own worktree entry (projectBinds).
 * The Home is $GUILD_BOX_HOME when set (the tests' temp Home), else HOME_ROOT. The box's environment drops secrets
 * (boxEnv). The network stays on. The binary is $GUILD_BWRAP, else `bwrap` on PATH. This module writes nothing itself.
 */
import { accessSync, constants, existsSync, realpathSync } from "node:fs";
import { delimiter, join } from "node:path";
import { checkoutProblem, worktreeEntry } from "./git-safe.ts";
import { ensureGitBoxFiles } from "./git-guard.ts";
import { HOME_ROOT } from "./home-root.ts";

/** A folder or file bound inside the box at the same path, or at `target` when it is given, writable unless `readOnly`. Binds are applied in the order given, so a later one wins over an earlier one beneath it. */
export type Bind = { source: string; target?: string; readOnly?: boolean };

/** The reason a sandboxed step blocks when bwrap cannot be found. */
export const BWRAP_MISSING = "bwrap is not installed";

/** The user's folders under $HOME that the box hides as empty tmpfs folders when they exist. */
const USER_DIRS = [
  ".ssh", ".gnupg", ".aws", ".azure", ".config/gcloud", ".config/gh", ".docker", ".kube", ".gemini", ".config/antigravity",
  ".claude", ".copilot", ".pi", ".codex", ".cursor", ".mozilla", ".config/google-chrome", ".config/chromium", ".config/BraveSoftware", ".local/share/keyrings",
];

/** The user's folders a Worker's harness needs to log in, so its box keeps them (read-only through the root): agy's login. Every other box hides them. */
export const WORKER_LOGIN_DIRS = [".config/antigravity"];

/** The user's files under $HOME that the box hides with /dev/null when they exist. */
const USER_FILES = [
  ".netrc", ".git-credentials", ".npmrc", ".pypirc", ".cargo/credentials", ".cargo/credentials.toml", ".claude.json",
  ".bash_history", ".zsh_history", ".python_history", ".node_repl_history", ".lesshst", ".wget-hsts",
];

/** Host sockets that reach the user's session or a daemon outside the box: the docker sockets and the system D-Bus, hidden with /dev/null when they exist. */
const SOCKET_FILES = ["/var/run/docker.sock", "/run/docker.sock", "/run/dbus/system_bus_socket"];

/** The Home's folders the box hides as tmpfs when they exist: the Backlog, cards, state, Evidence and Projects. */
const HOME_DIRS = ["backlog", "cards", "state", "evidence", "projects"];

/** The Home's private files the box hides with /dev/null when they exist. */
const HOME_FILES = ["ABOUT_ME.md", ".env", ".private-words"];

/** Environment names that are secrets or agent sockets: the box never gets them (boxEnv). */
const SECRET_NAME = /TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|API_KEY|PRIVATE_KEY|ACCESS_KEY|(^|_)(KEY|DSN)($|_)|DATABASE_URL|CONNECTION_STRING|(^|_)(PAT|COOKIE|SESSION)$|^npm_config_.*auth/i;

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

/** The masks for the host's session and daemon sockets: a tmpfs over /run/user/<uid> (systemd --user, D-Bus, the gnupg agent) and /dev/null over each docker and system D-Bus socket that exists. */
export function sessionMaskOptions(): string[] {
  const args: string[] = [];
  const uid = process.getuid?.();
  if (uid !== undefined && existsSync(`/run/user/${uid}`)) args.push("--tmpfs", `/run/user/${uid}`);
  const seen = new Set<string>();
  for (const socket of SOCKET_FILES.filter((file) => existsSync(file))) {
    const real = realpathSync(socket);
    if (!seen.has(real)) args.push("--ro-bind", "/dev/null", real);
    seen.add(real);
  }
  return args;
}

/** The PATH folders under the real home, which a throwaway home gives back read-only so the tools installed there still run. */
function pathUnderHome(realHome: string): string[] {
  return (process.env.PATH ?? "").split(delimiter).filter((dir) => dir.startsWith(`${realHome}/`) && existsSync(dir));
}

/** How a box differs from the default: `keep` names user folders left visible (WORKER_LOGIN_DIRS, a Worker only); `home` is a throwaway HOME on disk, fresh for each step, which also makes the real $HOME an empty tmpfs (Gate steps and setup), and `cache` a shared writable cache folder named to npm and pip by environment, never HOME; `emptyHome` makes the real $HOME an empty tmpfs and leaves HOME as it is (a lint run with nowhere to keep a cache). */
export type BoxOptions = { keep?: string[]; home?: string; emptyHome?: boolean; cache?: string };

/** The bwrap options for a box: the base, the session masks, the home or the private-path masks, each bind in the order given, the working folder, and die with the parent. */
export function boxOptions(binds: Bind[], cwd: string, opts: BoxOptions = {}): string[] {
  const realHome = process.env.HOME ?? "";
  const args = [...BOX_BASE, ...sessionMaskOptions()];
  if ((opts.home !== undefined || opts.emptyHome === true) && realHome !== "") {
    args.push("--tmpfs", realHome);
    for (const dir of pathUnderHome(realHome)) args.push("--ro-bind", dir, dir);
    args.push(...maskOptions("", boxHome()));
    if (opts.home !== undefined) args.push("--bind", opts.home, opts.home);
    if (opts.cache !== undefined) args.push("--bind", opts.cache, opts.cache);
  } else {
    args.push(...maskOptions(realHome, boxHome(), opts.keep));
  }
  for (const bind of binds) args.push(bind.readOnly === true ? "--ro-bind" : "--bind", bind.source, bind.target ?? bind.source);
  args.push("--chdir", cwd, "--die-with-parent");
  return args;
}

/** The environment a box gets: `env` without secrets, tokens, credential names, agent sockets and cloud or forge keys (ADR 0008). PATH, HOME, XDG_*, LANG and the GUILD_* badges stay. */
export function boxEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !(SECRET_NAME.test(key) || SECRET_PREFIX.test(key) || SECRET_EXACT.has(key))));
}

/** The binds for a box or a refusal: the reason git must not be trusted in the checkout. */
export type ProjectBinds = { binds: Bind[] } | { refused: string };

/**
 * The binds Project code runs with in one linked checkout (a worktree or the base checkout): the checkout, and the Project's git
 * common dir `trusted` (never the checkout's own answer, git-safe.ts) read-only with only what this checkout's commits need
 * writable again: objects, refs, logs, packed-refs when present, and its own worktree entry, whose config.worktree, gitdir and
 * commondir stay read-only. Refused when the checkout's .git is not the one git wrote (checkoutProblem) or is not a linked worktree.
 */
export function projectBinds(checkout: string, trusted: string): ProjectBinds {
  const problem = checkoutProblem(checkout, trusted);
  if (problem !== undefined) return { refused: problem };
  const entry = worktreeEntry(checkout);
  if (entry === undefined) return { refused: `${checkout}/.git is not a linked worktree, so it is not boxed` };
  ensureGitBoxFiles(trusted, entry);
  const writable = ["objects", "refs", "logs", "packed-refs"].map((name) => join(trusted, name)).filter((path) => existsSync(path));
  const guarded = ["config.worktree", "gitdir", "commondir"].map((name) => join(entry, name)).filter((path) => existsSync(path));
  return {
    binds: [
      { source: checkout },
      { source: trusted, readOnly: true },
      ...[...writable, entry].map((source) => ({ source })),
      ...guarded.map((source) => ({ source, readOnly: true })),
    ],
  };
}

/** The writable binds a Gate run gets, computed once per Gate run: projectBinds of its worktree (or base checkout, under records), then the Attempt's records folder. */
export function gateBinds(worktree: string, records: string, trusted: string): ProjectBinds {
  const project = projectBinds(worktree, trusted);
  return "refused" in project ? project : { binds: [...project.binds, { source: records }] };
}

/** The program, arguments and environment that run `argv` inside the box: bwrap with its options, then the command, with `env` minus its secrets (boxEnv), and HOME the throwaway home when `opts.home` is set (no XDG_* then: they would name the real one). Callers check bwrapBinary() first. */
export function boxedCommand(argv: string[], binds: Bind[], cwd: string, env: NodeJS.ProcessEnv, opts: BoxOptions = {}): { file: string; args: string[]; env: NodeJS.ProcessEnv } {
  const clean = boxEnv(env);
  const boxed = opts.home === undefined ? clean : { ...Object.fromEntries(Object.entries(clean).filter(([key]) => !key.startsWith("XDG_"))), HOME: opts.home, ...(opts.cache === undefined ? {} : { npm_config_cache: join(opts.cache, "npm"), PIP_CACHE_DIR: join(opts.cache, "pip") }) };
  return { file: bwrapBinary() ?? "bwrap", args: [...boxOptions(binds, cwd, opts), ...argv], env: boxed };
}
