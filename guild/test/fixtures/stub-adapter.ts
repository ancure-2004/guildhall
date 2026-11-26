#!/usr/bin/env node
/**
 * Stub Adapter: "works" a Ticket by applying a canned diff in the current
 * Ticket's copy and committing it, instead of calling agy.
 * Usage: stub-adapter.ts <diff-file>. With no argument (how the Runner starts it),
 * it reads $STUB_DIFF_DIR/$GUILD_TICKET.attempt-<n>.diff (n is $GUILD_ATTEMPT, default 1),
 * else $GUILD_TICKET.diff, and changes nothing when neither exists. Test hooks: STUB_WAIT_FILE
 * is waited for first (a test holds a run open); STUB_ENV_DIR gets <ticket>.json and
 * <ticket>.attempt-<n>.json with the env it was started with, and a copy of the Gate report it
 * was given (GUILD_GATE_REPORT) as <ticket>.attempt-<n>.report.md; STUB_QUEUE_CMD
 * runs (through sh) while it works the Ticket named by STUB_QUEUE_FOR; STUB_TOOL_CALLS=<n> sends
 * n PreToolUse calls into `guild hook` with this Worker's env, as a Worker's tool calls would. STUB_WORK_LOG gets a
 * "start <ticket> <ms>" line when it starts and "end <ticket> <ms>" when it exits; STUB_WORK_MS
 * is how long it then works (sleeps) before it applies its diff. STUB_PRINT is written to stdout first
 * (before STUB_WAIT_FILE is waited for). STUB_HANG=1 makes it sleep forever after its tool calls and
 * its setup command, so only a stop ends it. With STUB_ENV_DIR it also writes <ticket>.pid, its own pid.
 * Its final message: $STUB_DIFF_DIR/<ticket>.attempt-<n>.final.md (else <ticket>.final.md) is printed before it works.
 * STUB_TOUCH is a comma-separated list of absolute paths it overwrites while it works (the fingerprint
 * alarm's test), for the Ticket named by STUB_TOUCH_FOR, or for every Ticket when that is unset.
 * STUB_BLANK is a comma-separated list of absolute paths it empties while it works, for the same Ticket as STUB_TOUCH.
 * STUB_WAIT_FOR limits STUB_WAIT_FILE to the Ticket it names (one Worker held while another runs). STUB_EXIT=<n>
 * makes it exit n after printing its final message, before it applies its diff. STUB_LEAVE_GEMINI=1 makes
 * it create <GUILD_STATE>/../gemini/x at start, as agy's throwaway state folder would. With STUB_ENV_DIR it
 * also copies the Ticket's copy's .agents/hooks.json, as it starts, to <ticket>.attempt-<n>.hooks.json.
 * STUB_BOXED_CMD is a shell script it runs last, after committing, inside the Worker's Box (the copy bound alone, as
 * adapters/agy/worker.ts binds it), for the Ticket named by STUB_BOXED_FOR or for every Ticket when that is unset:
 * a Worker's forgery attempts. Its exit status is ignored.
 */
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { boxedCommand, projectBinds, WORKER_LOGIN_DIRS } from "../../src/sandbox.ts";

const [argDiff] = process.argv.slice(2);
const ticket = process.env.GUILD_TICKET ?? "";
const attempt = process.env.GUILD_ATTEMPT ?? "1";
const GUILD_BIN = join(import.meta.dirname, "../../bin/guild.ts");
if (process.env.STUB_PRINT) writeSync(1, `${process.env.STUB_PRINT}\n`);

const waitFile = process.env.STUB_WAIT_FILE;
const waitFor = process.env.STUB_WAIT_FOR;
if (!argDiff && waitFile && (waitFor === undefined || waitFor === ticket)) {
  while (!existsSync(waitFile)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
}

const workLog = process.env.STUB_WORK_LOG;
if (workLog) {
  appendFileSync(workLog, `start ${ticket} ${Date.now()}\n`);
  process.on("exit", () => appendFileSync(workLog, `end ${ticket} ${Date.now()}\n`));
}
const workMs = Number(process.env.STUB_WORK_MS ?? 0);
if (!argDiff && workMs > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, workMs);

if (process.env.STUB_ENV_DIR) {
  const env = JSON.stringify(process.env);
  writeFileSync(join(process.env.STUB_ENV_DIR, `${ticket}.json`), env);
  writeFileSync(join(process.env.STUB_ENV_DIR, `${ticket}.attempt-${attempt}.json`), env);
  writeFileSync(join(process.env.STUB_ENV_DIR, `${ticket}.pid`), String(process.pid));
  const hooks = join(process.cwd(), ".agents/hooks.json");
  if (existsSync(hooks)) copyFileSync(hooks, join(process.env.STUB_ENV_DIR, `${ticket}.attempt-${attempt}.hooks.json`));
  if (process.env.GUILD_GATE_REPORT) {
    copyFileSync(process.env.GUILD_GATE_REPORT, join(process.env.STUB_ENV_DIR, `${ticket}.attempt-${attempt}.report.md`));
  }
}

/** STUB_BACKGROUND_TRAP=<file> leaves a `sh` that ignores SIGTERM, with its pipes closed, and a `sleep 1000` under it; its pid goes to <file>. */
if (process.env.STUB_BACKGROUND_TRAP) {
  const leftover = spawn("sh", ["-c", 'trap "" TERM; sleep 1000'], { stdio: "ignore" });
  writeFileSync(process.env.STUB_BACKGROUND_TRAP, String(leftover.pid));
  leftover.unref();
}

/** STUB_BACKGROUND=<file> leaves a `sleep 1000` running in the Worker's group (sharing its stdout) and writes its pid to <file>. */
if (process.env.STUB_BACKGROUND) {
  const sleeper = spawn("sleep", ["1000"], { stdio: "inherit" });
  writeFileSync(process.env.STUB_BACKGROUND, String(sleeper.pid));
  sleeper.unref();
}

if (process.env.STUB_LEAVE_GEMINI && process.env.GUILD_STATE) {
  const gemini = join(process.env.GUILD_STATE, "..", "gemini");
  mkdirSync(gemini, { recursive: true });
  writeFileSync(join(gemini, "x"), "left behind\n");
}

for (let n = 1; n <= Number(process.env.STUB_TOOL_CALLS ?? 0); n++) {
  const call = { conversationId: "stub-conversation", toolCall: { id: `call-${n}`, name: "view_file", args: { AbsolutePath: "src/a.ts" } } };
  spawnSync(process.execPath, [GUILD_BIN, "hook", "pre-tool-use"], { input: JSON.stringify(call), env: process.env, stdio: ["pipe", "ignore", "inherit"] });
}

if (process.env.STUB_QUEUE_CMD && process.env.STUB_QUEUE_FOR === ticket) {
  const r = spawnSync("sh", ["-c", process.env.STUB_QUEUE_CMD], { stdio: ["ignore", "inherit", "inherit"] });
  if (r.status !== 0) process.exit(1);
}

const touchFor = process.env.STUB_TOUCH_FOR;
if (process.env.STUB_TOUCH && (touchFor === undefined || touchFor === ticket)) {
  for (const file of process.env.STUB_TOUCH.split(",")) writeFileSync(file, "touched by the stub Adapter\n");
}

if (process.env.STUB_BLANK && (touchFor === undefined || touchFor === ticket)) {
  for (const file of process.env.STUB_BLANK.split(",")) writeFileSync(file, "");
}

if (process.env.STUB_HANG) {
  for (;;) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
}

const diffDir = process.env.STUB_DIFF_DIR ?? "";
const attemptDiff = join(diffDir, `${ticket}.attempt-${attempt}.diff`);
const diffFile = argDiff ?? (existsSync(attemptDiff) ? attemptDiff : join(diffDir, `${ticket}.diff`));
const finalFile = [join(diffDir, `${ticket}.attempt-${attempt}.final.md`), join(diffDir, `${ticket}.final.md`)].find((f) => existsSync(f));
if (finalFile) writeSync(1, readFileSync(finalFile, "utf8"));
if (process.env.STUB_EXIT) process.exit(Number(process.env.STUB_EXIT));
if (!argDiff && !existsSync(diffFile)) process.exit(0);

function git(...args: string[]): void {
  const r = spawnSync("git", args, { stdio: "ignore" });
  if (r.status !== 0) process.exit(1);
}

git("apply", "--index", diffFile);
git("commit", "-q", "-m", "stub Adapter: apply canned diff");

const boxedFor = process.env.STUB_BOXED_FOR;
if (process.env.STUB_BOXED_CMD && (boxedFor === undefined || boxedFor === ticket)) {
  const cwd = process.cwd();
  const boxed = boxedCommand(["sh", "-c", process.env.STUB_BOXED_CMD], projectBinds(cwd), cwd, { ...process.env, GUILD_IN_BOX: "1" }, { keep: WORKER_LOGIN_DIRS });
  spawnSync(boxed.file, boxed.args, { cwd, env: boxed.env, stdio: ["ignore", "inherit", "inherit"] });
}

