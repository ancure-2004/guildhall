/**
 * The one place that builds a bwrap call (ADR 0008; day-3 ticket 11, day-4 ticket 14). A Worker (adapters/agy/worker.ts)
 * and each Gate step that runs Project code (gate/seams.ts, gate/run.ts, runner/steps.ts) start their program through
 * here, so the rules cannot drift. The box has its own PID namespace; the root is read-only and /tmp a fresh tmpfs; then
 * the host's session and daemon sockets are hidden (/run/user/<uid>, the docker and system D-Bus sockets); then the private
 * paths (the user's ~/.ssh, ~/.gnupg, credentials, other agents' state and shell histories as empty tmpfs folders or
 * /dev/null; the Home's backlog, cards, state, evidence and projects as tmpfs, its ABOUT_ME.md, .env and .private-words as
 * /dev/null); for a Gate step the whole real $HOME is a tmpfs and HOME is a throwaway folder on disk (`home`); then the
 * binds in the order given, each writable unless marked read-only. Of a Project only the Ticket's own copy, a full clone
 * that shares no file with the Master's copy, is bound (projectBinds), so a box cannot write anything else of it.
 * The Home is $GUILD_BOX_HOME when set (the tests' temp Home), else HOME_ROOT. The box's environment drops secrets
 * (boxEnv). The network stays on. The binary is $GUILD_BWRAP, else `bwrap` on PATH. This module writes nothing itself.
 */
import { accessSync, constants, existsSync, realpathSync, statSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { HOME_ROOT } from "../config/home-root.ts";
import { sandboxExecBinary, seatbeltCommand } from "./sandbox-seatbelt.ts";

/** A folder or file bound inside the box at the same path, or at `target` when it is given, writable unless `readOnly`. Binds are applied in the order given, so a later one wins over an earlier one beneath it. */
export type Bind = { source: string; target?: string; readOnly?: boolean };

/** The reason a sandboxed step blocks when bwrap cannot be found. */
export const BWRAP_MISSING = "bwrap is not installed";

/** The platform the sandbox dispatches on: `$GUILD_BOX_PLATFORM` when set (for testing), else `process.platform`. */
export function boxPlatform(): string {
  const configured = process.env.GUILD_BOX_PLATFORM;
  return configured !== undefined && configured !== "" ? configured : process.platform;
}

/** The reason a sandboxed step blocks when the platform's sandbox binary cannot be found. */
export function boxMissingMessage(): string {
  return boxPlatform() === "darwin" ? "sandbox-exec is not available" : BWRAP_MISSING;
}

/** The user's folders under $HOME that the box hides as empty tmpfs folders when they exist. */
const USER_DIRS = [
  ".ssh", ".gnupg", ".aws", ".azure", ".config/gcloud", ".config/gh", ".docker", ".kube", ".gemini", ".config/antigravity",
  ".claude", ".copilot", ".pi", ".codex", ".cursor", ".mozilla", ".config/google-chrome", ".config/chromium", ".config/BraveSoftware", ".local/share/keyrings",
  ".config/opencode", ".local/share/opencode",
];

/** The user's files under $HOME that the box hides with /dev/null when they exist. */
const USER_FILES = [
  ".netrc", ".git-credentials", ".npmrc", ".pypirc", ".cargo/credentials", ".cargo/credentials.toml", ".claude.json",
  ".bash_history", ".zsh_history", ".python_history", ".node_repl_history", ".lesshst", ".wget-hsts",
];

/** Host sockets that reach the user's session or a daemon outside the box: the docker sockets and the system D-Bus, hidden with /dev/null when they exist. */
const SOCKET_FILES = ["/var/run/docker.sock", "/run/docker.sock", "/run/dbus/system_bus_socket"];

/** The Home's folders the box hides as tmpfs when they exist: the Backlog, cards, state, Evidence and Projects. */
export const HOME_DIRS = ["backlog", "cards", "state", "evidence", "projects"];

/** The Home's private files the box hides with /dev/null when they exist. */
export const HOME_FILES = ["ABOUT_ME.md", ".env", ".private-words"];

/** Baseline environment keys allowed inside the sandbox (ADR 0015). */
const BOX_ENV_ALLOW = new Set([
  "PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE", "TERM",
  "NO_COLOR", "FORCE_COLOR", "CI", "TZ", "USER", "LOGNAME", "SHELL",
  "XDG_CACHE_HOME", "PIP_CACHE_DIR", "UV_CACHE_DIR", "AGY_CLI_FORCE_FILE_TOKEN_STORAGE",
  "PYTHONPATH", "PYTHONDONTWRITEBYTECODE",
  "SIGNAL_FIXTURE_DIR", "STALE_FIXTURE_DIR", "STRAY_FIXTURE_DIR",
]);

/** Safe environment key prefixes allowed inside the sandbox. */
const BOX_ENV_PREFIX = /^(GUILD_|VERIFY_|FAKE_|FIXTURE_|STUB_)/;

/** Secret substrings never allowed in npm_config_* variables. */
const NPM_CONFIG_SECRET = /auth|token|secret|password/i;

function boxEnvAllowed(key: string): boolean {
  if (BOX_ENV_ALLOW.has(key) || BOX_ENV_PREFIX.test(key)) return true;
  return /^npm_config_/i.test(key) && !NPM_CONFIG_SECRET.test(key);
}

/** Whether `file` is an executable file. */
export function executable(file: string): boolean {
  try {
    if (!statSync(file).isFile()) return false;
    accessSync(file, constants.X_OK);
    return true;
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

/** The sandbox binary for the active platform: `sandbox-exec` on darwin, `bwrap` on linux. */
export function boxBinary(): string | undefined {
  return boxPlatform() === "darwin" ? sandboxExecBinary() : bwrapBinary();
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
export function maskOptions(userHome: string, home: string): string[] {
  const args: string[] = [];
  const tmpfs = (path: string) => args.push("--tmpfs", path);
  const hide = (path: string) => args.push("--ro-bind", "/dev/null", path);
  if (userHome !== "") {
    for (const dir of USER_DIRS) if (existsSync(join(userHome, dir))) tmpfs(join(userHome, dir));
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

/** The PATH folders under the real home (plus sibling `lib` dirs for `bin` folders so symlinked global npm CLIs resolve), which a throwaway home gives back read-only so the tools installed there still run. */
function pathUnderHome(realHome: string): string[] {
  const result = new Set<string>();
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir.startsWith(`${realHome}/`) || !existsSync(dir)) continue;
    result.add(dir);
    if (dir.endsWith("/bin")) {
      const siblingLib = join(dirname(dir), "lib");
      if (siblingLib.startsWith(`${realHome}/`) && existsSync(siblingLib)) result.add(siblingLib);
    }
  }
  return [...result];
}

/** How a box differs from the default: `home` is a throwaway HOME on disk, fresh for each step, which also makes the real $HOME an empty tmpfs (Gate steps and setup), and `cache` a shared writable cache folder named to npm and pip by environment, never HOME, and `npmCache` npm's own folder when it is kept apart (one per Project: npm checks each package against the lock file's checksum, pip does not), bound read-only when `npmCacheReadOnly` (a step that runs Worker-written code: npm then also prefers the cache, `prefer_offline`, and keeps its logs in the step's HOME); `emptyHome` makes the real $HOME an empty tmpfs and leaves HOME as it is (a lint run with nowhere to keep a cache). */
export type BoxOptions = { home?: string; emptyHome?: boolean; cache?: string; npmCache?: string; npmCacheReadOnly?: boolean; allowEnv?: readonly string[] };

/** True when `/mnt` should be masked with an empty tmpfs (WSL2 with `/mnt/c` present and no box path under `/mnt`). */
function shouldMaskMnt(paths: readonly (string | undefined)[]): boolean {
  if (process.platform !== "linux" || !existsSync("/mnt/c")) return false;
  return !paths.some((p) => typeof p === "string" && (p === "/mnt" || p.startsWith("/mnt/")));
}

/** The bwrap options for a box: the base, the session masks, the home or the private-path masks, each bind in the order given, the working folder, and die with the parent. */
export function boxOptions(binds: Bind[], cwd: string, opts: BoxOptions = {}): string[] {
  const realHome = process.env.HOME ?? "";
  const args = [...BOX_BASE, ...sessionMaskOptions()];
  if (shouldMaskMnt([cwd, ...binds.flatMap((b) => [b.source, b.target]), opts.home, opts.cache, opts.npmCache, realHome, boxHome()])) {
    args.push("--tmpfs", "/mnt");
  }
  if ((opts.home !== undefined || opts.emptyHome === true) && realHome !== "") {
    args.push("--tmpfs", realHome);
    for (const dir of pathUnderHome(realHome)) args.push("--ro-bind", dir, dir);
    args.push(...maskOptions("", boxHome()));
    if (opts.home !== undefined) args.push("--bind", opts.home, opts.home);
    if (opts.cache !== undefined) args.push("--bind", opts.cache, opts.cache);
    if (opts.npmCache !== undefined) args.push(opts.npmCacheReadOnly === true ? "--ro-bind" : "--bind", opts.npmCache, opts.npmCache);
  } else {
    args.push(...maskOptions(realHome, boxHome()));
  }
  for (const bind of binds) args.push(bind.readOnly === true ? "--ro-bind" : "--bind", bind.source, bind.target ?? bind.source);
  args.push("--chdir", cwd, "--die-with-parent");
  return args;
}

/** The environment a box gets: `env` without secrets, tokens, credential names, agent sockets and cloud or forge keys (ADR 0008). PATH, HOME, XDG_*, LANG and the GUILD_* badges stay. */
export function boxEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([key]) => boxEnvAllowed(key)));
}

/**
 * The binds Project code runs with in one Ticket's copy (or a red-on-base checkout): that folder alone, writable. A Ticket's copy
 * is a full clone that shares no file with the Master's copy or another Ticket's (ticket 16), so nothing else of the Project is
 * bound: the box can write its copy and nothing more.
 */
export function projectBinds(copy: string): Bind[] {
  return [{ source: copy }];
}

/** The binds a Reviewer runs with (day-4 ticket 09): the Ticket's copy, read-only, so nothing it runs can write the Project. */
export function readOnlyBinds(copy: string): Bind[] {
  return [{ source: copy, readOnly: true }];
}

/** The writable binds a Gate run gets, computed once per Gate run: the Ticket's copy, then the Attempt's records folder. */
export function gateBinds(copy: string, records: string): Bind[] {
  return [...projectBinds(copy), { source: records }];
}

/** The program, arguments and environment that run `argv` inside the box: dispatches by `boxPlatform()` to `sandbox-exec` on darwin or `bwrap` on linux, with `env` minus its secrets (boxEnv), and HOME the throwaway home when `opts.home` is set (no XDG_* then: they would name the real one). Callers check boxBinary() first. */
export function boxedCommand(argv: string[], binds: Bind[], cwd: string, env: NodeJS.ProcessEnv, opts: BoxOptions = {}): { file: string; args: string[]; env: NodeJS.ProcessEnv } {
  const clean = boxEnv(env);
  if (opts.allowEnv) {
    for (const key of opts.allowEnv) {
      if (env[key] !== undefined) clean[key] = env[key];
    }
  }
  const boxed = opts.home === undefined ? clean : { ...Object.fromEntries(Object.entries(clean).filter(([key]) => !key.startsWith("XDG_"))), HOME: opts.home, ...(opts.cache === undefined ? {} : { npm_config_cache: opts.npmCache ?? join(opts.cache, "npm"), PIP_CACHE_DIR: join(opts.cache, "pip"), ...(opts.npmCacheReadOnly === true ? { npm_config_prefer_offline: "true", npm_config_logs_dir: join(opts.home, ".npm-logs") } : {}) }) };
  if (boxPlatform() === "darwin") {
    for (const b of binds) {
      if (b.target !== undefined && b.target !== b.source) {
        throw new Error(`Darwin sandbox-exec does not support bind.target differing from bind.source (${b.source} -> ${b.target})`);
      }
    }
    const realHome = process.env.HOME ?? "";
    const tmpdir = opts.home !== undefined ? join(opts.home, "tmp") : (boxed.TMPDIR ?? "/tmp");
    const readableRoots = [
      ...(opts.home !== undefined || opts.emptyHome === true ? pathUnderHome(realHome) : []),
      ...(opts.npmCache !== undefined && opts.npmCacheReadOnly === true ? [opts.npmCache] : []),
      ...binds.filter((b) => b.readOnly === true).map((b) => b.source),
    ];
    const writableRoots = [
      tmpdir,
      ...(opts.home !== undefined ? [opts.home] : []),
      ...(opts.cache !== undefined ? [opts.cache] : []),
      ...(opts.npmCache !== undefined && opts.npmCacheReadOnly !== true ? [opts.npmCache] : []),
      ...binds.filter((b) => b.readOnly !== true).map((b) => b.source),
    ];
    const binDir = opts.home !== undefined && existsSync(join(opts.home, "bin")) ? join(opts.home, "bin") : undefined;
    const wrappedArgv = ["/bin/sh", "-c", 'cd "$1" && shift && exec "$@"', "_", cwd, ...argv];
    return seatbeltCommand(wrappedArgv, {
      readableRoots,
      writableRoots,
      realHome,
      homeRoot: boxHome(),
      denyRealHome: opts.home !== undefined || opts.emptyHome === true,
    }, boxed, tmpdir, binDir);
  }
  return { file: bwrapBinary() ?? "bwrap", args: [...boxOptions(binds, cwd, opts), ...argv], env: boxed };
}
