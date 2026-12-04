/**
 * The Worker tests' shared fixture (adapters/agy/worker.ts; ADR 0008): a temp Home, a Ticket's copy (a clone), fake agy and fake
 * bwrap that record their argv and env, and the Attempt's folders. Every HOME here is a temp folder, and the real
 * agy and bwrap never run.
 */
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runSync, createFixtureProject, HOME_ROOT, tempDir, type FixtureProject } from "./harness.ts";

export const WORKER = join(HOME_ROOT, "adapters/agy/worker.ts");
export const PROMPT_TAIL = "you are the builder Worker for Ticket H-02";

/** A fake program: records its argv (NUL-separated) to <name>.args and its env to <name>.env, then runs `body`. */
export function fakeProgram(dir: string, name: string, body: string): void {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, name);
  writeFileSync(file, `#!/bin/sh\nprintf '%s\\0' "$@" > "$FAKE_RECORD_DIR/${name}.args"\nenv > "$FAKE_RECORD_DIR/${name}.env"\n${body}\n`);
  chmodSync(file, 0o755);
}

/** The fake bwrap: skips its own options (binds, --dev, --proc, --tmpfs, --chdir, --die-with-parent), then runs the command. A bind onto ~/.gemini is remembered as FAKE_GEMINI_SRC, which the agy it starts can list. */
export const FAKE_BWRAP_BODY = `while :; do
  case "$1" in
    --ro-bind) case "$3" in */antigravity-cli/antigravity-oauth-token) FAKE_TOKEN_SRC="$2"; FAKE_TOKEN_DST="$3"; FAKE_TOKEN_RO=1; export FAKE_TOKEN_SRC FAKE_TOKEN_DST FAKE_TOKEN_RO ;; esac; shift 3 ;;
    --bind) [ "$(basename "$3")" = ".gemini" ] && FAKE_GEMINI_SRC="$2"; export FAKE_GEMINI_SRC; shift 3 ;;
    --dev|--proc|--tmpfs) shift 2 ;;
    --chdir) cd "$2" || exit 2; shift 2 ;;
    --die-with-parent|--unshare-pid) shift ;;
    *) break ;;
  esac
done
exec "$@"`;

/** The agy login file as the Guild login folder holds it, relative to a HOME (adapters/agy/login.ts LOGIN_TOKEN; a test may not import adapters/). */
export const TOKEN_PATH = ".gemini/antigravity-cli/antigravity-oauth-token";

/** The fake agy that logs in only the way ticket 17 allows: the file switch set, the token bound read-only at ~/.gemini and not empty. It lists its Guild login copy to login-listing.txt; otherwise it prints agy's waiting line and exits 1. */
export const LOGIN_AGY_BODY = `(cd "$GUILD_RECORDS/agy-login" 2>/dev/null && find . -type f | sort) > "$FAKE_RECORD_DIR/login-listing.txt"
if [ "$AGY_CLI_FORCE_FILE_TOKEN_STORAGE" = 1 ] && [ "$FAKE_TOKEN_DST" = "$HOME/.gemini/antigravity-cli/antigravity-oauth-token" ] && [ "$FAKE_TOKEN_RO" = 1 ] && [ -s "$FAKE_TOKEN_SRC" ]; then
  echo "fake agy: logged in"; touch "$FAKE_RECORD_DIR/agy.ok"; exit 0
fi
echo "Waiting for authentication (timeout 60s)..."; exit 1`;

/** The fake agy: prints one line and exits with FAKE_AGY_EXIT (default 0). */
export const FAKE_AGY_BODY = `echo "fake agy output"\nexit "\${FAKE_AGY_EXIT:-0}"`;

export type Fixture = {
  root: string;
  home: string;
  record: string;
  bin: string;
  copy: string;
  project: FixtureProject;
  state: string;
  attemptDir: string;
  ticketFile: string;
  env: NodeJS.ProcessEnv;
  /** The Guild login folder (GUILD_LOGIN_DIR): holds the login token, as the Master's sign-in leaves it. */
  login: string;
};

/** A temp Home (HOME with a small fake ~/.gemini), a Ticket's copy (a clone), fake agy and bwrap on a bin folder, and the Attempt's GUILD_STATE. */
export function fixture(attempt = 1, extra: NodeJS.ProcessEnv = {}): Fixture {
  const root = tempDir("agy-worker-");
  const home = join(root, "home");
  const gemini = join(home, ".gemini");
  mkdirSync(join(gemini, "config/projects"), { recursive: true });
  writeFileSync(join(gemini, "config/projects/keep.json"), "{}\n");
  mkdirSync(join(gemini, "antigravity-cli/bin"), { recursive: true });
  writeFileSync(join(gemini, "antigravity-cli/bin/helper"), "helper\n");
  writeFileSync(join(gemini, "antigravity-cli/settings.json"), "{}\n");
  writeFileSync(join(gemini, "antigravity-cli/installation_id"), "id\n");
  writeFileSync(join(gemini, "antigravity-cli/jetski_state.pbtxt"), "post_onboarding: {}\n");
  writeFileSync(join(gemini, "antigravity-cli/conversations.db"), "old conversations stay out\n");
  const record = join(root, "record");
  mkdirSync(record, { recursive: true });
  const bin = join(root, "bin");
  fakeProgram(bin, "agy", FAKE_AGY_BODY);
  fakeProgram(bin, "bwrap", FAKE_BWRAP_BODY);
  const project = createFixtureProject({ files: { "src/a.ts": "export const a = 1;\n" } });
  const copy = join(root, "projects", "herald--H-02");
  project.git("clone", "-q", "--no-hardlinks", project.dir, copy);
  project.git("-C", copy, "checkout", "-q", "-b", "guild/H-02");
  const attemptDir = join(root, "runs", "H-02", `attempt-${attempt}`);
  const state = join(attemptDir, "state");
  mkdirSync(state, { recursive: true });
  const ticketFile = join(root, "state", "tickets", "herald", "H-02.md");
  mkdirSync(join(root, "state", "tickets", "herald"), { recursive: true });
  writeFileSync(ticketFile, "# H-02\n");
  const login = join(root, "agy-login");
  mkdirSync(join(login, ".gemini/antigravity-cli"), { recursive: true });
  writeFileSync(join(login, TOKEN_PATH), "fixture-login-token\n");
  const env: NodeJS.ProcessEnv = {
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    HOME: home,
    FAKE_RECORD_DIR: record,
    GUILD_BOX_PLATFORM: "linux",
    GUILD_BWRAP: join(bin, "bwrap"),
    GUILD_ROLE: "builder",
    GUILD_TICKET: "H-02",
    GUILD_BASE: "abc123",
    GUILD_PROJECT_DIR: copy,
    GUILD_TICKET_FILE: ticketFile,
    GUILD_MODEL: "gemini-4-hydrogen-low",
    GUILD_PLAYBOOK: "feature",
    GUILD_STATE: state,
    GUILD_RECORDS: attemptDir,
    GUILD_BOX_HOME: root,
    GUILD_ATTEMPT: String(attempt),
    GUILD_CONFIG: join(root, "guild.config.json"),
    GUILD_LOGIN_DIR: login,
    ...extra,
  };
  return { root, home, record, bin, copy, project, state, attemptDir, ticketFile, env, login };
}

/** The worker run as its own process, the way the Runner starts an Adapter (no arguments, cwd the Ticket's copy). */
export function runWorker(f: Fixture, env: NodeJS.ProcessEnv = f.env) {
  return runSync(process.execPath, [WORKER], { cwd: f.copy, env, encoding: "utf8" });
}

/** A recorded fake call's argv, from its NUL-separated record. */
export function argsOf(f: Fixture, name: string): string[] {
  return readFileSync(join(f.record, `${name}.args`), "utf8").split("\0").slice(0, -1);
}

/** A recorded fake call's env, as name to value. */
export function envOf(f: Fixture, name: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of readFileSync(join(f.record, `${name}.env`), "utf8").split("\n")) {
    const at = line.indexOf("=");
    if (at > 0) out[line.slice(0, at)] = line.slice(at + 1);
  }
  return out;
}

/** The bwrap options, as the pairs of arguments the fake recorded before the command: the value after each option. */
export function bwrapArgs(f: Fixture): string[] {
  return argsOf(f, "bwrap");
}

/** The command bwrap ran: everything from `agy` on. */
export function agyArgs(f: Fixture): string[] {
  const args = bwrapArgs(f);
  return args.slice(args.indexOf("agy"));
}

/** The (source, target) pairs of every --bind in the recorded bwrap call. */
export function binds(f: Fixture): Array<[string, string]> {
  const args = bwrapArgs(f);
  const out: Array<[string, string]> = [];
  for (let i = 0; i < args.length; i++) if (args[i] === "--bind") out.push([args[i + 1], args[i + 2]]);
  return out;
}


/** The index of the bwrap option `flag` followed by `source` and `target`, or -1. */
export function bindAt(args: string[], flag: string, source: string, target: string): number {
  return args.findIndex((a, i) => a === flag && args[i + 1] === source && args[i + 2] === target);
}

