/**
 * Shared test harness. Tests drive `guild` only as a subprocess (the Seam),
 * against a fixture Project and the stub Adapter. No network, no agy.
 */
import { type ChildProcess } from "node:child_process";
import { chmodSync, closeSync, mkdirSync, mkdtempSync, openSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { HOME_ROOT } from "../src/home-root.ts";
import { runSync, startProcess } from "./processes.ts";
export { HOME_ROOT };
export const GUILD_BIN = join(HOME_ROOT, "guild/bin/guild.ts");
/** Stand-in for a real Adapter's Worker: `stub-adapter.ts <diff-file>` in a worktree. */
export const STUB_ADAPTER_BIN = join(import.meta.dirname, "fixtures/stub-adapter.ts");

export { beforeEach, runSync, startProcess, test } from "./processes.ts";

/** Whether `check` holds within `ms` (polled every 50 ms): true when it does, false when the time is up. */
export async function until(check: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) return false;
    await new Promise((done) => setTimeout(done, 50));
  }
  return true;
}

/** Whether a process with this pid exists (a zombie counts until it is reaped). */
export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Every temp folder lives under one root, removed when the test process exits. */
const TEMP_ROOT = mkdtempSync(join(tmpdir(), "guild-tests-"));
process.on("exit", () => rmSync(TEMP_ROOT, { recursive: true, force: true }));

export function tempDir(prefix = "tmp-"): string {
  return mkdtempSync(join(TEMP_ROOT, prefix));
}

/** Env that keeps git and any harness away from the Master's real config. */
function isolatedEnv(home: string): Record<string, string> {
  return {
    HOME: home,
    XDG_CONFIG_HOME: join(home, ".config"),
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Fixture",
    GIT_AUTHOR_EMAIL: "fixture@example.invalid",
    GIT_COMMITTER_NAME: "Fixture",
    GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  };
}

const FIXTURE_HOME = tempDir("guild-fixture-home-");
const FIXTURE_ENV = { ...process.env, ...isolatedEnv(FIXTURE_HOME) };

export type GuildResult = {
  code: number | null;
  stdout: string;
  stderr: string;
  /** The temp HOME guild ran with; inspect it for files guild wrote there. */
  home: string;
};

export type GuildOptions = {
  cwd?: string;
  /** Extra env; `HOME` here replaces the fresh temp HOME. */
  env?: Record<string, string>;
  /** Written to guild's stdin (e.g. hook JSON). */
  input?: string;
  /** Give guild a stdin that fails when read (a write-only file), instead of `input`. */
  unreadableStdin?: boolean;
};

/** A guild child process started now, and the result once it closes. */
export type RunningGuild = { child: ChildProcess; result: Promise<GuildResult> };

/**
 * Start `guild <args>` in a child process without waiting. HOME is a fresh temp folder unless
 * `env.HOME` is given, so a test can never touch the real ~/.gemini or ~/.claude.
 */
export function startGuild(args: string[], opts: GuildOptions = {}): RunningGuild {
  const home = opts.env?.HOME ?? tempDir("guild-home-");
  const env = { ...process.env, ...isolatedEnv(home), ...opts.env };
  const stdin = opts.unreadableStdin ? openSync(join(tempDir("guild-stdin-"), "write-only"), "w") : "pipe";
  const child = startProcess(process.execPath, [GUILD_BIN, ...args], {
    cwd: opts.cwd ?? HOME_ROOT,
    env,
    stdio: [stdin, "pipe", "pipe"],
  });
  if (typeof stdin === "number") closeSync(stdin);
  const result = new Promise<GuildResult>((done, fail) => {
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (d) => (stdout += d));
    child.stderr?.on("data", (d) => (stderr += d));
    child.on("error", fail);
    child.on("close", (code) => done({ code, stdout, stderr, home }));
    child.stdin?.end(opts.input ?? "");
  });
  return { child, result };
}

/** Run `guild <args>` and wait for it to finish (see startGuild). */
export function runGuild(args: string[], opts: GuildOptions = {}): Promise<GuildResult> {
  return startGuild(args, opts).result;
}

/** Run git in a fixture folder with the isolated env; the outcome, never thrown. */
function runGit(cwd: string, args: string[], env: Record<string, string> = {}) {
  const r = runSync("git", args, { cwd, env: { ...FIXTURE_ENV, ...env }, encoding: "utf8" });
  return { code: r.status, stdout: r.stdout.trim(), stderr: r.stderr };
}

/**
 * Fake Verifier: exits with the next queued code (see setVerifierExits), else 0.
 * The queue lives in the git common dir, so it is shared by worktrees and never dirties the tree.
 */
const FAKE_VERIFIER = `#!/bin/sh
cd "$(dirname "$0")" || exit 2
[ -n "$VERIFY_EVIDENCE_DIR" ] && env > "$VERIFY_EVIDENCE_DIR/env.txt"
q="$(git rev-parse --path-format=absolute --git-common-dir)/fixture-verifier-exits"
[ -s "$q" ] || exit 0
code=$(head -n 1 "$q")
if [ "$(wc -l < "$q")" -gt 1 ]; then tail -n +2 "$q" > "$q.tmp" && mv "$q.tmp" "$q"; fi
exit "$code"
`;

export type FixtureProject = {
  dir: string;
  /** The single commit the fixture starts on. */
  baseSha: string;
  /** Run git in the fixture; returns trimmed stdout, throws on failure. */
  git(...args: string[]): string;
  /** Run git in the fixture and report the outcome (hooks may refuse it), with extra env. */
  tryGit(args: string[], env?: Record<string, string>): { code: number | null; stdout: string; stderr: string };
  /** Write a file (relative path), creating folders. Does not commit. */
  write(path: string, content: string): void;
  /** Queue the fake Verifier's (`./verify`) exit codes; the last one repeats. */
  setVerifierExits(...codes: Array<0 | 1 | 2>): void;
};

/**
 * A tiny git repo in a temp folder: `files` plus a fake Verifier at `./verify`,
 * all in one base commit on branch `main`.
 */
export function createFixtureProject(opts: { files?: Record<string, string> } = {}): FixtureProject {
  const dir = tempDir("guild-fixture-");
  const tryGit: FixtureProject["tryGit"] = (args, env) => runGit(dir, args, env);
  const git = (...args: string[]) => {
    const r = tryGit(args);
    if (r.code !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
    return r.stdout;
  };
  const write = (path: string, content: string) => {
    const full = join(dir, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  };
  git("init", "-q", "-b", "main");
  write("verify", FAKE_VERIFIER);
  chmodSync(join(dir, "verify"), 0o755);
  for (const [path, content] of Object.entries(opts.files ?? {})) write(path, content);
  git("add", "-A");
  git("commit", "-q", "-m", "fixture base");
  const commonDir = git("rev-parse", "--path-format=absolute", "--git-common-dir");
  return {
    dir,
    baseSha: git("rev-parse", "HEAD"),
    git,
    tryGit,
    write,
    setVerifierExits: (...codes) =>
      writeFileSync(join(commonDir, "fixture-verifier-exits"), codes.map((c) => `${c}\n`).join("")),
  };
}

/**
 * Build a canned diff: what the tree's diff would be after writing `files`.
 * The fixture is left as it was.
 */
export function makeDiff(project: FixtureProject, files: Record<string, string>): string {
  for (const [path, content] of Object.entries(files)) project.write(path, content);
  project.git("add", "-A");
  const diff = project.git("diff", "--cached", "--binary") + "\n";
  project.git("reset", "-q", "--hard", "HEAD");
  return diff;
}

/**
 * An executable the Runner can run as GUILD_ADAPTER: the stub Adapter with no argument, so it
 * reads its diff per Ticket from $STUB_DIFF_DIR (see fixtures/stub-adapter.ts).
 */
export function stubAdapterCommand(): string {
  const file = join(tempDir("guild-adapter-"), "stub-adapter");
  writeFileSync(file, `#!/bin/sh\nexec ${shellQuote(process.execPath)} ${shellQuote(STUB_ADAPTER_BIN)} "$@"\n`);
  chmodSync(file, 0o755);
  return file;
}

function shellQuote(s: string): string {
  return `'${s.replaceAll("'", `'\\''`)}'`;
}

/** Have the stub Adapter "work" a Ticket in `worktreeDir` by applying `diff` and committing. */
export function stubAdapterWork(worktreeDir: string, diff: string): { code: number | null; stderr: string } {
  const diffFile = join(tempDir("guild-diff-"), "ticket.diff");
  writeFileSync(diffFile, diff);
  const r = runSync(process.execPath, [STUB_ADAPTER_BIN, diffFile], {
    cwd: worktreeDir,
    env: FIXTURE_ENV,
    encoding: "utf8",
  });
  return { code: r.status, stderr: r.stderr };
}
