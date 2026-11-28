/**
 * The Cloud Worker tests' shared fixture (adapters/agy/cloud-worker.ts; ADR 0010):
 * a temp Home, a bare repo as origin, a Ticket copy, and a fake agy on PATH.
 */
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createFixtureProject, HOME_ROOT, runSync, tempDir, type FixtureProject } from "./harness.ts";
import { FAKE_BWRAP_BODY } from "./agy-worker-fixture.ts";

export const CLOUD_WORKER = join(HOME_ROOT, "adapters/agy/cloud-worker.ts");
export const TOKEN_PATH = ".gemini/antigravity-cli/antigravity-oauth-token";

/** A fake program: records its argv to <name>.args and env to <name>.env, then runs body. */
export function fakeProgram(dir: string, name: string, body: string): void {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, name);
  writeFileSync(file, `#!/bin/sh\nprintf '%s\\0' "$@" > "$FAKE_RECORD_DIR/${name}.args"\nenv > "$FAKE_RECORD_DIR/${name}.env"\n${body}\n`);
  chmodSync(file, 0o755);
}

/** The fake cloud agy node script that answers colour queries, answers trust questions, echoes prompt, and pushes branch. */
export const FAKE_CLOUD_AGY_NODE = `
const { execSync } = require("node:child_process");
const { writeFileSync, existsSync } = require("node:fs");
const { join } = require("node:path");

const recordDir = process.env.FAKE_RECORD_DIR || "";
const args = process.argv.slice(2);
const promptIdx = args.indexOf("--prompt-interactive");
const prompt = promptIdx !== -1 ? args[promptIdx + 1] : "";
if (recordDir && prompt) {
  writeFileSync(join(recordDir, "prompt.txt"), prompt);
}

const skipColor = process.env.FAKE_SKIP_COLOR === "1";
const skipTrust = process.env.FAKE_SKIP_TRUST === "1";
const skipPush = process.env.FAKE_SKIP_PUSH === "1";
const delayPushMs = Number(process.env.FAKE_DELAY_PUSH_MS || "0");
const exitCode = process.env.FAKE_EXIT_CODE !== undefined ? Number(process.env.FAKE_EXIT_CODE) : undefined;

function pushBranch() {
  try {
    const ticket = process.env.GUILD_TICKET || "H-02";
    const dir = process.env.GUILD_PROJECT_DIR;
    const gitCmd = dir ? "git -C " + dir : "git";
    execSync(gitCmd + " push origin HEAD:refs/heads/guild/" + ticket, { stdio: "ignore" });
  } catch {}
}

async function run() {
  if (process.stdin.setRawMode) process.stdin.setRawMode(true);

  if (!skipColor) {
    process.stdout.write("\\x1b]11;?\\x07");
    await new Promise((resolve) => {
      let buf = "";
      function onData(chunk) {
        buf += chunk.toString();
        if (buf.includes("\\x1b]11;rgb:0000/0000/0000\\x1b\\\\")) {
          process.stdin.removeListener("data", onData);
          if (recordDir) writeFileSync(join(recordDir, "color.ok"), "ok\\n");
          resolve();
        }
      }
      process.stdin.on("data", onData);
    });
  }

  if (!skipTrust) {
    process.stdout.write("Do you trust the contents of this project?\\n");
    await new Promise((resolve) => {
      let enters = 0;
      function finish() {
        process.stdin.removeListener("data", onData);
        if (recordDir) writeFileSync(join(recordDir, "trust.enters"), String(enters));
        resolve();
      }
      function onData(chunk) {
        for (const ch of chunk.toString()) {
          if (ch === "\\r") enters++;
        }
        if (enters > 0) {
          setTimeout(finish, 50);
        }
      }
      process.stdin.on("data", onData);
    });
  }

  process.stdout.write(prompt + "\\n");

  if (!skipPush && delayPushMs === 0) {
    pushBranch();
  } else if (!skipPush && delayPushMs > 0) {
    setTimeout(pushBranch, delayPushMs);
  }

  process.stdout.write("\\nGUILD-DONE\\n");

  if (exitCode !== undefined) {
    process.exit(exitCode);
  }

  await new Promise((resolve) => setTimeout(resolve, 10000));
}

run();
`;

export type FixtureOptions = {
  attempt?: number;
  extra?: NodeJS.ProcessEnv;
  projectPlaybook?: string;
  customAgyBody?: string;
};

export type Fixture = {
  root: string;
  home: string;
  record: string;
  bin: string;
  origin: string;
  copy: string;
  project: FixtureProject;
  state: string;
  attemptDir: string;
  ticketFile: string;
  env: NodeJS.ProcessEnv;
  login: string;
};

/** A temp Home, bare origin repo, Ticket copy, and fake cloud agy on PATH. */
export function fixture(opts: FixtureOptions = {}): Fixture {
  const attempt = opts.attempt ?? 1;
  const root = tempDir("agy-cloud-");
  const home = join(root, "home");
  const record = join(root, "record");
  mkdirSync(record, { recursive: true });
  const bin = join(root, "bin");
  mkdirSync(bin, { recursive: true });
  const scriptPath = join(bin, "fake-cloud-agy.cjs");
  writeFileSync(scriptPath, FAKE_CLOUD_AGY_NODE);
  const agyBody = opts.customAgyBody ?? `exec node "${scriptPath}" "$@"`;
  fakeProgram(bin, "agy", agyBody);
  fakeProgram(bin, "bwrap", FAKE_BWRAP_BODY);

  const origin = join(root, "remote", "repo.git");
  mkdirSync(origin, { recursive: true });
  runSync("git", ["init", "--bare", "-q", "-b", "main", origin]);

  const project = createFixtureProject({ files: { "src/a.ts": "export const a = 1;\n" } });
  project.git("remote", "add", "origin", origin);
  if (opts.projectPlaybook !== undefined) {
    project.write("playbooks/feature.md", opts.projectPlaybook);
    project.git("add", "playbooks/feature.md");
    project.git("commit", "-q", "-m", "project playbook");
  }
  project.git("push", "-q", "-u", "origin", "main");
  const baseSha = project.git("rev-parse", "HEAD");

  const copy = join(root, "projects", "herald--H-02");
  runSync("git", ["clone", "-q", origin, copy]);
  runSync("git", ["checkout", "-q", "-b", "guild/H-02"], { cwd: copy });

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
    GUILD_BWRAP: join(bin, "bwrap"),
    GUILD_ROLE: "builder",
    GUILD_TICKET: "H-02",
    GUILD_BASE: baseSha,
    GUILD_PROJECT_DIR: copy,
    GUILD_TICKET_FILE: ticketFile,
    GUILD_MODEL: "gemini-3.8-flash-low",
    GUILD_PLAYBOOK: "feature",
    GUILD_STATE: state,
    GUILD_RECORDS: attemptDir,
    GUILD_ATTEMPT: String(attempt),
    GUILD_LOGIN_DIR: login,
    GUILD_ISSUE: "42",
    GUILD_CLOUD_PROJECT: "herald-remote",
    GUILD_POLL_INTERVAL_MS: "50",
    ...opts.extra,
  };

  return { root, home, record, bin, origin, copy, project, state, attemptDir, ticketFile, env, login };
}

/** Run adapters/agy/cloud-worker.ts as its own process. */
export function runCloudWorker(f: Fixture, env: NodeJS.ProcessEnv = f.env) {
  return runSync(process.execPath, [CLOUD_WORKER], { cwd: f.copy, env, encoding: "utf8" });
}

/** Read recorded prompt. */
export function recordedPrompt(f: Fixture): string {
  return readFileSync(join(f.record, "prompt.txt"), "utf8");
}
