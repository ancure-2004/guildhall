/**
 * The real agy Adapter (day-3 ticket 11, part A): adapters/agy/worker.ts runs agy inside bwrap with a throwaway
 * agy state folder. A fake `agy` and a fake `bwrap` record their argv and env, so the launch is checked without
 * the real agy (no quota) and without touching the real ~/.gemini: every HOME here is a temp folder.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createFixtureProject, HOME_ROOT, runGuild, tempDir, type FixtureProject } from "./harness.ts";
import { queue, setup } from "./runner-setup.ts";

const WORKER = join(HOME_ROOT, "adapters/agy/worker.ts");
const PROMPT_TAIL = "you are the builder Worker for Ticket H-02";

/** A fake program: records its argv (NUL-separated) to <name>.args and its env to <name>.env, then runs `body`. */
function fakeProgram(dir: string, name: string, body: string): void {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, name);
  writeFileSync(file, `#!/bin/sh\nprintf '%s\\0' "$@" > "$FAKE_RECORD_DIR/${name}.args"\nenv > "$FAKE_RECORD_DIR/${name}.env"\n${body}\n`);
  chmodSync(file, 0o755);
}

/** The fake bwrap: skips its own options (binds, --dev, --proc, --tmpfs, --chdir, --die-with-parent), then runs the command. A bind onto ~/.gemini is remembered as FAKE_GEMINI_SRC, which the agy it starts can list. */
const FAKE_BWRAP_BODY = `while :; do
  case "$1" in
    --ro-bind) shift 3 ;;
    --bind) [ "$(basename "$3")" = ".gemini" ] && FAKE_GEMINI_SRC="$2"; export FAKE_GEMINI_SRC; shift 3 ;;
    --dev|--proc|--tmpfs) shift 2 ;;
    --chdir) cd "$2" || exit 2; shift 2 ;;
    --die-with-parent) shift ;;
    *) break ;;
  esac
done
exec "$@"`;

/** The fake agy: prints one line and exits with FAKE_AGY_EXIT (default 0). */
const FAKE_AGY_BODY = `echo "fake agy output"\nexit "\${FAKE_AGY_EXIT:-0}"`;

type Fixture = {
  root: string;
  home: string;
  record: string;
  bin: string;
  worktree: string;
  common: string;
  project: FixtureProject;
  state: string;
  attemptDir: string;
  ticketFile: string;
  env: NodeJS.ProcessEnv;
};

/** A temp Home (HOME with a small fake ~/.gemini), a worktree, fake agy and bwrap on a bin folder, and the Attempt's GUILD_STATE. */
function fixture(attempt = 1, extra: NodeJS.ProcessEnv = {}): Fixture {
  const root = tempDir("agy-worker-");
  const home = join(root, "home");
  const gemini = join(home, ".gemini");
  mkdirSync(join(gemini, "config/projects"), { recursive: true });
  writeFileSync(join(gemini, "config/projects/keep.json"), "{}\n");
  mkdirSync(join(gemini, "antigravity-cli/bin"), { recursive: true });
  writeFileSync(join(gemini, "antigravity-cli/bin/helper"), "helper\n");
  writeFileSync(join(gemini, "antigravity-cli/settings.json"), "{}\n");
  writeFileSync(join(gemini, "antigravity-cli/installation_id"), "id\n");
  writeFileSync(join(gemini, "antigravity-cli/conversations.db"), "old conversations stay out\n");
  const record = join(root, "record");
  mkdirSync(record, { recursive: true });
  const bin = join(root, "bin");
  fakeProgram(bin, "agy", FAKE_AGY_BODY);
  fakeProgram(bin, "bwrap", FAKE_BWRAP_BODY);
  const project = createFixtureProject({ files: { "src/a.ts": "export const a = 1;\n" } });
  const worktree = join(root, "projects", "herald--H-02");
  project.git("worktree", "add", "-q", "-b", "guild/H-02", worktree, "main");
  const common = join(project.dir, ".git");
  const attemptDir = join(root, "runs", "H-02", `attempt-${attempt}`);
  const state = join(attemptDir, "state");
  mkdirSync(state, { recursive: true });
  const ticketFile = join(root, "state", "tickets", "herald", "H-02.md");
  const env: NodeJS.ProcessEnv = {
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    HOME: home,
    FAKE_RECORD_DIR: record,
    GUILD_BWRAP: join(bin, "bwrap"),
    GUILD_ROLE: "builder",
    GUILD_TICKET: "H-02",
    GUILD_BASE: "abc123",
    GUILD_PROJECT_DIR: worktree,
    GUILD_TICKET_FILE: ticketFile,
    GUILD_MODEL: "gemini-3.8-flash-low",
    GUILD_PLAYBOOK: "feature",
    GUILD_STATE: state,
    GUILD_ATTEMPT: String(attempt),
    GUILD_CONFIG: join(root, "guild.config.json"),
    ...extra,
  };
  return { root, home, record, bin, worktree, common, project, state, attemptDir, ticketFile, env };
}

/** The worker run as its own process, the way the Runner starts an Adapter (no arguments, cwd the worktree). */
function runWorker(f: Fixture, env: NodeJS.ProcessEnv = f.env) {
  return spawnSync(process.execPath, [WORKER], { cwd: f.worktree, env, encoding: "utf8" });
}

/** A recorded fake call's argv, from its NUL-separated record. */
function argsOf(f: Fixture, name: string): string[] {
  return readFileSync(join(f.record, `${name}.args`), "utf8").split("\0").slice(0, -1);
}

/** A recorded fake call's env, as name to value. */
function envOf(f: Fixture, name: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of readFileSync(join(f.record, `${name}.env`), "utf8").split("\n")) {
    const at = line.indexOf("=");
    if (at > 0) out[line.slice(0, at)] = line.slice(at + 1);
  }
  return out;
}

/** The bwrap options, as the pairs of arguments the fake recorded before the command: the value after each option. */
function bwrapArgs(f: Fixture): string[] {
  return argsOf(f, "bwrap");
}

/** The command bwrap ran: everything from `agy` on. */
function agyArgs(f: Fixture): string[] {
  const args = bwrapArgs(f);
  return args.slice(args.indexOf("agy"));
}

/** The (source, target) pairs of every --bind in the recorded bwrap call. */
function binds(f: Fixture): Array<[string, string]> {
  const args = bwrapArgs(f);
  const out: Array<[string, string]> = [];
  for (let i = 0; i < args.length; i++) if (args[i] === "--bind") out.push([args[i + 1], args[i + 2]]);
  return out;
}

test("the bwrap call binds the worktree, the git common dir, the state folder and a throwaway ~/.gemini, then runs agy with the proved arguments", () => {
  const f = fixture();
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const b = binds(f);
  const copy = join(f.attemptDir, "gemini");
  assert.ok(b.some(([src, dst]) => src === copy && dst === join(f.home, ".gemini")), `the copy is bound at ~/.gemini: ${JSON.stringify(b)}`);
  assert.ok(b.some(([src, dst]) => src === f.worktree && dst === f.worktree), "the worktree is bound at its own path");
  assert.ok(b.some(([src, dst]) => src === f.state && dst === f.state), "GUILD_STATE is bound at its own path");
  assert.ok(b.some(([src, dst]) => src === f.common && dst === f.common), "the Project's git common dir is bound at its own path");
  const args = bwrapArgs(f);
  assert.deepEqual(args.slice(0, 8), ["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--tmpfs"], "the read-only root comes first");
  assert.equal(args[8], "/tmp");
  assert.deepEqual(args.slice(args.indexOf("--chdir"), args.indexOf("--chdir") + 2), ["--chdir", f.worktree]);
  assert.ok(args.includes("--die-with-parent"));
  const prompt = agyArgs(f).at(-1) ?? "";
  assert.deepEqual(agyArgs(f).slice(0, -1), ["agy", "--new-project", "--agent", "builder", "--model", "gemini-3.8-flash-low", "--dangerously-skip-permissions", "-p"]);
  assert.ok(prompt.includes(PROMPT_TAIL), prompt);
});

test("each GUILD_* badge reaches the fake agy, and so do the paths its hooks read", () => {
  const f = fixture();
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const env = envOf(f, "agy");
  assert.equal(env.GUILD_ROLE, "builder");
  assert.equal(env.GUILD_TICKET, "H-02");
  assert.equal(env.GUILD_BASE, "abc123");
  assert.equal(env.GUILD_PROJECT_DIR, f.worktree);
  assert.equal(env.GUILD_TICKET_FILE, f.ticketFile);
  assert.equal(env.GUILD_MODEL, "gemini-3.8-flash-low");
  assert.equal(env.GUILD_PLAYBOOK, "feature");
  assert.equal(env.GUILD_STATE, f.state);
  assert.equal(env.GUILD_ATTEMPT, "1");
  assert.equal(env.GUILD_CONFIG, f.env.GUILD_CONFIG);
  assert.equal(env.GUILD_GATE_REPORT, undefined, "Attempt 1 has no Gate report");
});

test("Attempt 2's prompt names the Gate report, and Attempt 1's does not", () => {
  const first = fixture(1);
  assert.equal(runWorker(first).status, 0);
  assert.doesNotMatch(agyArgs(first).at(-1) ?? "", /This is Attempt/);

  const report = join(tempDir("gate-report-"), "gate-report.md");
  writeFileSync(report, "# Gate report\n");
  const second = fixture(2, { GUILD_ATTEMPT: "2", GUILD_GATE_REPORT: report });
  const r = runWorker(second);
  assert.equal(r.status, 0, r.stderr);
  const prompt = agyArgs(second).at(-1) ?? "";
  assert.match(prompt, /This is Attempt 2\. The Gate refused the last Attempt; read its Gate report first: /);
  assert.ok(prompt.includes(report), prompt);
  assert.equal(envOf(second, "agy").GUILD_GATE_REPORT, report);
});

test("the throwaway copy is deleted afterwards, and the real ~/.gemini is untouched", () => {
  const f = fixture();
  const before = readFileSync(join(f.home, ".gemini/config/projects/keep.json"), "utf8");
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(existsSync(join(f.attemptDir, "gemini")), false, "the copy is removed");
  assert.equal(readFileSync(join(f.home, ".gemini/config/projects/keep.json"), "utf8"), before);
  assert.deepEqual(readFileSync(join(f.home, ".gemini/antigravity-cli/conversations.db"), "utf8"), "old conversations stay out\n");
});

test("the copy holds only config, bin, settings.json and installation_id while agy runs", () => {
  const f = fixture();
  const seen = join(f.record, "copy-listing.txt");
  fakeProgram(f.bin, "agy", `cd "$FAKE_GEMINI_SRC" && find . -type f | sort > "${seen}"\necho done`);
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const listing = readFileSync(seen, "utf8").trim().split("\n").sort();
  assert.deepEqual(listing, [
    "./antigravity-cli/bin/helper",
    "./antigravity-cli/installation_id",
    "./antigravity-cli/settings.json",
    "./config/projects/keep.json",
  ]);
});

test("worker.ts exits with agy's exit code and streams agy's output", () => {
  const f = fixture(1, { FAKE_AGY_EXIT: "7" });
  const r = runWorker(f);
  assert.equal(r.status, 7, r.stderr);
  assert.match(r.stdout, /fake agy output/);
});

test("without agy on PATH, worker.ts says so in one line and exits non-zero", () => {
  const f = fixture();
  const empty = join(f.root, "empty-bin");
  mkdirSync(empty);
  const r = runWorker(f, { ...f.env, PATH: empty });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /agy is not installed/);
  assert.equal(existsSync(join(f.record, "bwrap.args")), false, "nothing runs without agy");
});

test("without bwrap, worker.ts says so in one line and exits non-zero", () => {
  const f = fixture();
  const r = runWorker(f, { ...f.env, GUILD_BWRAP: "", PATH: join(f.root, "no-such-dir") });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /bwrap is not installed/);
  assert.equal(existsSync(join(f.record, "agy.args")), false, "agy does not run without bwrap");
});

test("guild run with GUILD_ADAPTER unset starts the real Adapter, so the Ticket's worker.log holds the fake agy's output", async () => {
  const bin = tempDir("fake-path-");
  fakeProgram(bin, "agy", FAKE_AGY_BODY);
  fakeProgram(bin, "bwrap", FAKE_BWRAP_BODY);
  const record = tempDir("record-");
  const t = setup();
  delete t.env.GUILD_ADAPTER;
  t.env.PATH = `${bin}:${process.env.PATH ?? ""}`;
  t.env.FAKE_RECORD_DIR = record;
  await queue(t);
  const r = await runGuild(["run"], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
  const log = readFileSync(join(t.state, "runs", "H-02", "attempt-1", "worker.log"), "utf8");
  assert.match(log, /fake agy output/);
  assert.equal(existsSync(join(record, "agy.args")), true, "the fake agy was started");
});

/** The index of the bwrap option `flag` followed by `source` and `target`, or -1. */
function bindAt(args: string[], flag: string, source: string, target: string): number {
  return args.findIndex((a, i) => a === flag && args[i + 1] === source && args[i + 2] === target);
}

test("the box re-binds the git common dir's hooks, config and info read-only after the writable bind, and a worktree's config.worktree too", () => {
  const f = fixture();
  const worktreeConfig = join(f.common, "worktrees", "herald--H-02", "config.worktree");
  writeFileSync(worktreeConfig, "[core]\n");
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const args = bwrapArgs(f);
  const writable = bindAt(args, "--bind", f.common, f.common);
  assert.ok(writable >= 0, "the common dir is still bound writable");
  for (const name of ["hooks", "config", "info"]) {
    const path = join(f.common, name);
    assert.ok(bindAt(args, "--ro-bind", path, path) > writable, `${name} is read-only after the common dir`);
  }
  assert.ok(bindAt(args, "--ro-bind", worktreeConfig, worktreeConfig) > writable, "config.worktree is read-only");
});

test("a Project with no hooks folder gets an empty one before the box starts, bound read-only", () => {
  const f = fixture();
  rmSync(join(f.common, "hooks"), { recursive: true, force: true });
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(f.common, "hooks")), "the hooks folder was created");
  const args = bwrapArgs(f);
  const hooks = join(f.common, "hooks");
  assert.ok(bindAt(args, "--ro-bind", hooks, hooks) > bindAt(args, "--bind", f.common, f.common));
});
