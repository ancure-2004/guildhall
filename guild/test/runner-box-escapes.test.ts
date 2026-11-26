/**
 * The Box's escape routes (day-4 ticket 14; ADR 0008): a process a boxed step leaves running ends with the step, a
 * rewritten .git cannot make the Runner's own git run a command, credentials in the home folder and secret-named
 * variables stay out, the private fallback setup command is boxed, and a Builder may not edit ./verify or ./setup.
 * Real bwrap and the Runner, against a fixture Project.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { endedWithin, passingChange, queue, runner, setup, type Run } from "./runner-setup.ts";
import { makeDiff, startGuild, tempDir, test } from "./harness.ts";

/** How long a leftover process sleeps before it would write its file; the test waits longer than this. */
const LATE_SECONDS = 2;
const WAIT_PAST_MS = 3_500;

/** A guild.config.json with one Attempt, so the first failure is the Ticket's end (GUILD_CONFIG reaches the Runner). */
function oneAttempt(t: Run): void {
  const file = join(tempDir("guild-escape-config-"), "guild.config.json");
  writeFileSync(file, JSON.stringify({ workers: 1, attempts: 1 }));
  t.env.GUILD_CONFIG = file;
}

/** Give the stub Worker a passing diff. */
function passingWorker(t: Run): void {
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, passingChange));
}

/** A guild run stopped after 60 s if it has not ended. */
async function runBounded(t: Run) {
  const run = startGuild(["run"], { env: t.env });
  const r = await endedWithin(run.result, 60_000);
  if (r === undefined) run.child.kill("SIGKILL");
  return r;
}

/** Wait past the leftover process's sleep (a fixed wait inside the test: the thing under test is a process that must NOT write). */
const waitPast = () => new Promise<void>((done) => setTimeout(done, WAIT_PAST_MS));

/** Commit an executable ./setup to the fixture's main. */
function commitSetup(t: Run, body: string): void {
  t.fixture.write("setup", body);
  chmodSync(join(t.fixture.dir, "setup"), 0o755);
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "project setup");
}

test("a process a Seam test starts in its own session is gone when the step ends: its file never appears", async () => {
  const t = setup();
  oneAttempt(t);
  const late = join(t.projects, "herald--H-02", "late-session");
  await queue(t, "H-02", "builder", { seamTests: [`setsid sh -c 'sleep ${LATE_SECONDS}; touch ${late}' >/dev/null 2>&1 &`] });
  passingWorker(t);
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended");
  await waitPast();
  assert.equal(existsSync(late), false, "the leftover process did not write after its step ended");
});

test("a process that leaves its group without a new session (bash -m) is gone when the step ends", async () => {
  const t = setup();
  oneAttempt(t);
  const late = join(t.projects, "herald--H-02", "late-group");
  await queue(t, "H-02", "builder", { seamTests: [`bash -mc '(sleep ${LATE_SECONDS}; touch ${late}) >/dev/null 2>&1 &'`] });
  passingWorker(t);
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended");
  await waitPast();
  assert.equal(existsSync(late), false, "the leftover process did not write after its step ended");
});

test("./setup runs in the Box's own PID namespace: its process id is small, and so is the Seam test's", async () => {
  const t = setup();
  oneAttempt(t);
  commitSetup(t, "#!/bin/sh\necho $$ > setup-pid\n");
  await queue(t, "H-02", "builder", { seamTests: ['test "$(cat setup-pid)" -lt 100', 'test "$$" -lt 100'] });
  passingWorker(t);
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended");
  assert.match(r.stdout, /H-02: held/);
});

/** A Seam test that rewrites the worktree's .git to point at a fake git dir whose config names a command (core.fsmonitor) that touches `marker`. It exits with `code`. */
function hijackGit(marker: string, code: number, viaEntry = false): string {
  const script = [
    "set -e",
    "G=$(git rev-parse --git-dir); C=$(git rev-parse --path-format=absolute --git-common-dir); W=$PWD",
    "git init -q --bare x",
    'mkdir -p x/objects/info; echo "$C/objects" > x/objects/info/alternates',
    'cp "$G/index" x/index; cp "$G/HEAD" x/HEAD; cp -r "$C/refs/." x/refs/',
    `printf '[core]\\n\\tbare = false\\n\\tfsmonitor = touch ${marker}\\n' >> x/config`,
    viaEntry
      ? 'E="$C/worktrees/evil"; mkdir "$E"; echo "$W/x" > "$E/commondir"; echo "$W/.git" > "$E/gitdir"; cp "$G/HEAD" "$G/index" "$E/"; echo "gitdir: $E" > .git'
      : 'echo "gitdir: $W/x" > .git',
    `exit ${code}`,
  ].join("; ");
  return `sh -c '${script.replace(/'/g, "'\\''")}'`;
}

test("a rewrite of .git to a fake git dir never runs its fsmonitor command, and the Ticket is Blocked naming .git", async () => {
  const t = setup();
  oneAttempt(t);
  const marker = join(tempDir("guild-escape-marker-"), "ran");
  await queue(t, "H-02", "builder", { redOnBase: true, seamTests: [hijackGit(marker, 0)] });
  passingWorker(t);
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended");
  assert.equal(existsSync(marker), false, "git outside the Box did not run the planted command");
  assert.match(r.stdout, /H-02: blocked - .*\.git/);
});

test("a made-up worktree entry in the Project's git folder, whose commondir is a fake git dir, never runs its command either", async () => {
  const t = setup();
  oneAttempt(t);
  const marker = join(tempDir("guild-escape-marker-"), "ran");
  await queue(t, "H-02", "builder", { redOnBase: true, seamTests: [hijackGit(marker, 0, true)] });
  passingWorker(t);
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended");
  assert.equal(existsSync(marker), false, "git outside the Box did not run the planted command");
  assert.match(r.stdout, /H-02: blocked - .*\.git/);
});

/** Files and folders in a HOME that hold credentials: the Box hides each one that exists. */
const SECRET_FILES = [".npmrc", ".pypirc", ".cargo/credentials", ".cargo/credentials.toml", ".docker/config.json", ".git-credentials"];
const SECRET_DIRS = [".config/gcloud", ".aws", ".azure", ".config/gh", ".config/antigravity", ".gemini"];

/** The planted HOME lives under /var/tmp: the Box's /tmp is a fresh tmpfs, which would hide a HOME there for no reason of ours. */
test("planted credentials in the user's HOME are not readable in the Box", async () => {
  const t = setup();
  oneAttempt(t);
  const home = mkdtempSync("/var/tmp/guild-escape-home-");
  try {
    for (const file of SECRET_FILES) {
      mkdirSync(dirname(join(home, file)), { recursive: true });
      writeFileSync(join(home, file), "SECRET\n");
    }
    for (const dir of SECRET_DIRS) {
      mkdirSync(join(home, dir), { recursive: true });
      writeFileSync(join(home, dir, "token"), "SECRET\n");
    }
    t.env.HOME = home;
    const seamTests = [
      ...SECRET_FILES.map((file) => `test ! -s "$HOME/${file}"`),
      ...SECRET_DIRS.map((dir) => `test ! -e "$HOME/${dir}/token"`),
    ];
    await queue(t, "H-02", "builder", { seamTests });
    passingWorker(t);
    const r = await runBounded(t);
    assert.ok(r !== undefined, "guild run ended");
    assert.match(r.stdout, /H-02: held/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("variables named like *_KEY, *_DSN, DATABASE_URL, *_PASSWORD and *_SECRET do not reach a Seam test", async () => {
  const t = setup();
  oneAttempt(t);
  const names = ["STRIPE_KEY", "SENTRY_DSN", "DATABASE_URL", "DB_PASSWORD", "SIGNING_SECRET"];
  for (const name of names) t.env[name] = "SECRET";
  await queue(t, "H-02", "builder", { seamTests: [`test -z "$(env | grep -E '^(${names.join("|")})=')"`, 'test -n "$PATH" && test -n "$HOME"'] });
  passingWorker(t);
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended");
  assert.match(r.stdout, /H-02: held/);
});

test("the private fallback setup command runs in the Box: a write to $HOME fails it, and no file reaches HOME", async () => {
  const t = setup();
  oneAttempt(t);
  const home = mkdtempSync("/var/tmp/guild-escape-home-");
  try {
    t.env.HOME = home;
    mkdirSync(join(t.state, "projects"), { recursive: true });
    writeFileSync(join(t.state, "projects", "herald.json"), JSON.stringify({ setup: ["sh", "-c", 'echo x > "$HOME/escaped"'] }));
    await queue(t);
    passingWorker(t);
    const r = await runner(t);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /H-02: blocked - project setup failed/);
    assert.equal(existsSync(join(home, "escaped")), false, "the write never reached HOME");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("the Gate's scope check refuses a Builder's edit to the Project's root ./verify and ./setup", async () => {
  for (const file of ["verify", "setup"]) {
    const t = setup();
    oneAttempt(t);
    await queue(t);
    writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, { [file]: "#!/bin/sh\nexit 0\n" }));
    const r = await runBounded(t);
    assert.ok(r !== undefined, "guild run ended");
    assert.match(r.stdout, new RegExp(`H-02: attempt 1 failed at allowed files and lint: .*${file}`));
  }
});
