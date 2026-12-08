/**
 * Shared test harness. Tests drive `guild` only as a subprocess (the Seam),
 * against a fixture Project and the stub Adapter. No network, no agy.
 */
import { type ChildProcess } from "node:child_process";
import { chmodSync, closeSync, mkdirSync, mkdtempSync, openSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { HOME_ROOT } from "../src/config/home-root.ts";
import { runSync, startProcess } from "./processes.ts";
export { HOME_ROOT };
/** The Master's shell may set GUILD_* (GUILD_STATE, GUILD_PROJECTS_DIR in ~/.bashrc): drop every inherited one, so a test sees only what it sets itself and never the real state folder. */
for (const key of Object.keys(process.env)) if (key.startsWith("GUILD_")) delete process.env[key];
export const GUILD_BIN = join(HOME_ROOT, "guild/bin/guild.ts");
/** Stand-in for a real Adapter's Worker: `stub-adapter.ts <diff-file>` in a Ticket's copy. */
export const STUB_ADAPTER_BIN = join(import.meta.dirname, "fixtures/stub-adapter.ts");
/** The Backlog tool pinned in the Home's own devDependencies: a Gate step's Box hides the Master's global install, so tests never rely on it. */
export const BACKLOG_TOOL_BIN = join(HOME_ROOT, "node_modules/.bin/tasks-axi");

export { alive, beforeEach, runSync, startProcess, test, until } from "./processes.ts";

let boxAnswer: boolean | undefined;
/** Whether the real Box (`bwrap` on Linux, `/usr/bin/sandbox-exec` on Darwin) can start here: never inside a Gate step's own Box (no nested namespaces), so tests that run it skip there and run in the full suite before every push. */
export function boxCanStart(): boolean {
  boxAnswer ??=
    process.platform === "darwin"
      ? runSync("/usr/bin/sandbox-exec", ["-p", "(version 1)(allow default)", "true"], { encoding: "utf8" }).status === 0
      : runSync("bwrap", ["--ro-bind", "/", "/", "--dev", "/dev", "--unshare-pid", "true"], { encoding: "utf8" }).status === 0;
  return boxAnswer;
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
  const env = { ...process.env, ...isolatedEnv(home), GUILD_PROJECTS_DIR: tempDir("guild-projects-"), GUILD_TASKS_AXI: BACKLOG_TOOL_BIN, ...opts.env };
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
 * Fake Verifier: exits with the next code of its committed list (see setVerifierExits), the last one repeating, else 0.
 * Each Ticket's copy is a clone of its own, so the count of runs lives in that copy's own git folder (a box may write it, and
 * it never dirties the tree): every Ticket gets the list from its first run.
 */
const FAKE_VERIFIER = `#!/bin/sh
cd "$(dirname "$0")" || exit 2
[ -n "$VERIFY_EVIDENCE_DIR" ] && env > "$VERIFY_EVIDENCE_DIR/env.txt"
[ -s .fixture-verifier-exits ] || exit 0
count="$(git rev-parse --git-dir)/fixture-verifier-count"
n=$(cat "$count" 2>/dev/null || echo 0)
n=$((n + 1))
echo "$n" > "$count"
total=$(wc -l < .fixture-verifier-exits)
[ "$n" -gt "$total" ] && n=$total
exit "$(sed -n "\${n}p" .fixture-verifier-exits)"
`;

export type FixtureProject = {
  dir: string;
  /** The single commit the fixture starts on. */
  baseSha: string;
  /** Run git in the fixture; returns trimmed stdout, throws on failure. */
  git(...args: string[]): string;
  /** Run git in the fixture and report the outcome (hooks may refuse it), with extra env. */
  tryGit(args: string[], env?: Record<string, string>): { code: number | null; stdout: string; stderr: string };
  /** Tell the fixture where Ticket copies are made (`<Project>--<ticket>` folders); setVerifierExits then throws once one exists. */
  watchCopies(dir: string): void;
  /** Write a file (relative path), creating folders. Does not commit. */
  write(path: string, content: string): void;
  /** Set the fake Verifier's (`./verify`) exit codes, in turn, the last one repeating, by committing them to main (each Ticket's copy then counts its own runs). */
  setVerifierExits(...codes: Array<0 | 1 | 2>): void;
};

/**
 * A tiny git repo in a temp folder: `files` plus a fake Verifier at `./verify`,
 * all in one base commit on branch `main`.
 */
export function createFixtureProject(opts: { files?: Record<string, string> } = {}): FixtureProject {
  const dir = tempDir("guild-fixture-");
  let copiesIn: string | undefined;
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
  return {
    dir,
    baseSha: git("rev-parse", "HEAD"),
    git,
    tryGit,
    write,
    watchCopies: (dir) => {
      copiesIn = dir;
    },
    setVerifierExits: (...codes) => {
      if (copiesIn !== undefined && readdirSync(copiesIn).some((name) => name.includes("--"))) {
        throw new Error(`a Ticket's copy exists in ${copiesIn}: setVerifierExits must come before the run, or the copy never sees the new exit codes`);
      }
      write(".fixture-verifier-exits", codes.map((c) => `${c}\n`).join(""));
      git("add", ".fixture-verifier-exits");
      git("commit", "-q", "-m", "fixture Verifier exit codes");
      rmSync(join(dir, ".git", "fixture-verifier-count"), { force: true });
    },
  };
}

/**
 * Build a canned diff: what the tree's diff would be after writing `files`.
 * The fixture is left as it was.
 */
export function makeDiff(project: FixtureProject, files: Record<string, string>): string {
  const paths = Object.keys(files);
  if (paths.length === 0) return "\n";
  for (const [path, content] of Object.entries(files)) project.write(path, content);
  project.git("add", "--", ...paths);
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

/** Have the stub Adapter "work" a Ticket in `copyDir` by applying `diff` and committing. */
export function stubAdapterWork(copyDir: string, diff: string): { code: number | null; stderr: string } {
  const diffFile = join(tempDir("guild-diff-"), "ticket.diff");
  writeFileSync(diffFile, diff);
  const r = runSync(process.execPath, [STUB_ADAPTER_BIN, diffFile], {
    cwd: copyDir,
    env: FIXTURE_ENV,
    encoding: "utf8",
  });
  return { code: r.status, stderr: r.stderr };
}
