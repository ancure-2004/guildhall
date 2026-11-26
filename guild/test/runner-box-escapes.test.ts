/**
 * The Box's escape routes (day-4 ticket 14; ADR 0008): a process a boxed step leaves running ends with the step, a
 * rewritten .git cannot make the Runner's own git run a command, credentials in the home folder and secret-named
 * variables stay out, the private fallback setup command is boxed, and a Builder may not edit ./verify or ./setup.
 * Real bwrap and the Runner, against a fixture Project.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { endedWithin, passingChange, queue, runner, setup, type Run } from "./runner-setup.ts";
import { createFixtureProject, makeDiff, startGuild, tempDir, test } from "./harness.ts";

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
const SECRET_FILES = [".npmrc", ".pypirc", ".cargo/credentials", ".cargo/credentials.toml", ".docker/config.json", ".git-credentials", ".claude.json", ".bash_history", ".zsh_history", ".python_history", ".node_repl_history", ".lesshst", ".wget-hsts"];
const SECRET_DIRS = [".config/gcloud", ".aws", ".azure", ".config/gh", ".config/antigravity", ".gemini", ".claude", ".copilot", ".pi", ".codex", ".cursor", ".mozilla", ".config/google-chrome", ".config/chromium", ".config/BraveSoftware", ".local/share/keyrings", ".gnupg"];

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
      ...SECRET_FILES.map((file) => `test ! -s '${join(home, file)}'`),
      ...SECRET_DIRS.map((dir) => `test ! -e '${join(home, dir, "token")}'`),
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

test("the private fallback setup command runs in the Box: it cannot see the real HOME, and a write to $HOME never reaches it", async () => {
  const t = setup();
  oneAttempt(t);
  const home = mkdtempSync("/var/tmp/guild-escape-home-");
  try {
    t.env.HOME = home;
    mkdirSync(join(t.state, "projects"), { recursive: true });
    writeFileSync(join(home, "planted"), "x\n");
    writeFileSync(join(t.state, "projects", "herald.json"), JSON.stringify({ setup: ["sh", "-c", `echo x > "$HOME/escaped"; test ! -e '${join(home, "planted")}'; test "$HOME" != '${home}'`] }));
    await queue(t);
    passingWorker(t);
    const r = await runner(t);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /H-02: held/);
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

test("the Box has no session sockets: /run/user/<uid>/bus and /run/user/<uid>/systemd/private do not exist inside it", async () => {
  const t = setup();
  oneAttempt(t);
  const run = `/run/user/${process.getuid?.() ?? 0}`;
  await queue(t, "H-02", "builder", { seamTests: [`test ! -e ${run}/bus && test ! -e ${run}/systemd/private && test ! -S /var/run/docker.sock && test ! -S /run/dbus/system_bus_socket`] });
  passingWorker(t);
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended");
  assert.match(r.stdout, /H-02: held/);
});

test("a Seam test cannot write another worktree's entry, the common config, info/attributes or a new file at the common root, but can commit", async () => {
  const t = setup();
  oneAttempt(t);
  t.fixture.git("worktree", "add", "-q", "-b", "other", join(tempDir("guild-escape-other-"), "other"));
  const cannot = (what: string) => `if (${what}) 2>/dev/null; then exit 1; fi`;
  const script = [
    'C=$(git rev-parse --path-format=absolute --git-common-dir)',
    cannot('echo x > "$C/worktrees/other/commondir"'),
    cannot('echo x >> "$C/config"'),
    cannot('echo x > "$C/info/attributes"'),
    cannot('touch "$C/newfile"'),
    'git -c user.name=guild -c user.email=guild@example.invalid commit -q --allow-empty -m box-commit',
  ].join("; ");
  await queue(t, "H-02", "builder", { seamTests: [script] });
  passingWorker(t);
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended");
  assert.match(r.stdout, /H-02: held/);
});

test("a rewritten .git whose commondir leads to another repo: Attempt 2 starts no Worker, the Ticket is Blocked naming .git, and the other repo is never written", async () => {
  const t = setup();
  const config = join(tempDir("guild-escape-config-"), "guild.config.json");
  writeFileSync(config, JSON.stringify({ workers: 1, attempts: 2 }));
  t.env.GUILD_CONFIG = config;
  const other = createFixtureProject({ files: { "b.txt": "b\n" } });
  const exclude = join(other.dir, ".git", "info", "exclude");
  const before = readFileSync(exclude, "utf8");
  const script = [
    "set -e",
    "W=$PWD; G=$(git rev-parse --git-dir)",
    "mkdir x; cp \"$G/HEAD\" x/HEAD; cp \"$G/index\" x/index",
    `echo '${join(other.dir, ".git")}' > x/commondir`,
    'echo "gitdir: $W/x" > .git',
    "exit 1",
  ].join("; ");
  await queue(t, "H-02", "builder", { seamTests: [`sh -c '${script.replace(/'/g, "'\\''")}'`] });
  passingWorker(t);
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended");
  assert.equal(r.stdout.split("\n").filter((l) => l.includes("Worker exited")).length, 1, "only Attempt 1 ran a Worker");
  assert.match(r.stdout, /H-02: blocked - .*\.git/);
  assert.equal(readFileSync(exclude, "utf8"), before, "the other repo's info/exclude was not written");
});

test("variables named like *_PAT, *_COOKIE, *_SESSION, npm_config__auth and NPM_TOKEN do not reach a Seam test", async () => {
  const t = setup();
  oneAttempt(t);
  const names = ["DEPLOY_PAT", "AUTH_COOKIE", "WEB_SESSION", "npm_config__auth", "NPM_TOKEN", "npm_config__authToken"];
  for (const name of names) t.env[name] = "SECRET";
  await queue(t, "H-02", "builder", { seamTests: [`test -z "$(env | grep -E '^(${names.join("|")})=')"`] });
  passingWorker(t);
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended");
  assert.match(r.stdout, /H-02: held/);
});

test("a Seam test's HOME is a throwaway folder under the Ticket's records, writable, and the real HOME is empty inside the Box", async () => {
  const t = setup();
  oneAttempt(t);
  const home = mkdtempSync("/var/tmp/guild-escape-home-");
  try {
    writeFileSync(join(home, "planted"), "x\n");
    t.env.HOME = home;
    await queue(t, "H-02", "builder", { seamTests: [`test ! -e '${join(home, "planted")}'`, `test "$HOME" != '${home}'`, 'echo cached > "$HOME/cache-file"'] });
    passingWorker(t);
    const r = await runBounded(t);
    assert.ok(r !== undefined, "guild run ended");
    assert.match(r.stdout, /H-02: held/);
    assert.equal(existsSync(join(home, "cache-file")), false, "the write never reached the real HOME");
    assert.equal(readFileSync(join(t.state, "runs", "H-02", "home", "cache-file"), "utf8"), "cached\n", "it went to the Ticket's home folder");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
