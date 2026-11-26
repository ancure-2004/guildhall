/**
 * A Project's own ./setup (day-4 ticket 06): run once in each new worktree before the Worker, and in the red-on-base
 * checkout before the Seam tests, inside the box; the private setup command is the fallback; a failing or hung setup
 * Blocks the Ticket with its last output lines and no further Attempt. Real bwrap and the Runner, against a fixture Project.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { endedWithin, killRecorded, passingChange, queue, runner, setup, outcomes, type Run } from "./runner-setup.ts";
import { makeDiff, startGuild, tempDir, test, type GuildResult } from "./harness.ts";

/** A guild.config.json with one Worker and the given Attempts (GUILD_CONFIG reaches the Runner). */
function attempts(t: Run, n: number): void {
  const file = join(tempDir("guild-setup-config-"), "guild.config.json");
  writeFileSync(file, JSON.stringify({ workers: 1, attempts: n }));
  t.env.GUILD_CONFIG = file;
}

/** Give the stub Worker a passing diff, and a folder where it records that it started (STUB_ENV_DIR). */
function passingWorker(t: Run): string {
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, passingChange));
  const envDir = tempDir("guild-setup-envs-");
  t.env.STUB_ENV_DIR = envDir;
  return envDir;
}

/** Commit an executable ./setup (or any file body) to the fixture's main, so new worktrees have it. */
function commitSetup(t: Run, body: string): void {
  t.fixture.write("setup", body);
  chmodSync(join(t.fixture.dir, "setup"), 0o755);
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "project setup");
}

/** A guild run that is stopped after 60 s if it has not ended (a hang is a failed test, not a stuck suite). */
async function runBounded(t: Run): Promise<GuildResult | undefined> {
  const run = startGuild(["run"], { env: t.env });
  const r = await endedWithin(run.result, 60_000);
  if (r === undefined) run.child.kill("SIGKILL");
  return r;
}

test("./setup runs in the new worktree before the Worker starts: the Worker finds its marker and the Ticket is held", async () => {
  const t = setup();
  attempts(t, 1);
  const envDir = passingWorker(t);
  commitSetup(t, "#!/bin/sh\necho ran > setup-marker\n");
  await queue(t, "H-02", "builder", { seamTests: ["test -f setup-marker"] });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held - /);
  assert.ok(existsSync(join(envDir, "H-02.json")), "the Worker started, after the setup passed");
});

test("a failing ./setup Blocks the Ticket with its last output lines, and no Worker starts", async () => {
  const t = setup();
  attempts(t, 3);
  const envDir = passingWorker(t);
  commitSetup(t, "#!/bin/sh\necho 'fetching deps'\necho 'npm ERR! no network' >&2\nexit 3\n");
  await queue(t, "H-02");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - project setup failed: \.\/setup exit 3: fetching deps \/ npm ERR! no network/);
  assert.equal(existsSync(join(envDir, "H-02.json")), false, "no Worker started");
  const lines = outcomes(t);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].attempts, 0);
  assert.equal(lines[0].state, "blocked");
});

test("a ./setup that runs past the Gate timeout is stopped and Blocks the Ticket as timed out, with no Worker", async () => {
  const t = setup();
  attempts(t, 3);
  const envDir = passingWorker(t);
  commitSetup(t, "#!/bin/sh\necho 'waiting'\nsleep 30\n");
  t.env.GUILD_GATE_STEP_TIMEOUT_MS = "500";
  await queue(t, "H-02");

  const r = await runBounded(t);
  assert.ok(r !== undefined, "the run ended");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - project setup failed: \.\/setup timed out after 500 ms: waiting/);
  assert.equal(existsSync(join(envDir, "H-02.json")), false, "no Worker started");
});

test("./setup runs inside the box: a write to $HOME fails it, and no file reaches HOME", async () => {
  const t = setup();
  const home = mkdtempSync("/var/tmp/guild-setup-home-");
  try {
    t.env.HOME = home;
    attempts(t, 1);
    passingWorker(t);
    commitSetup(t, '#!/bin/sh\ntouch "$HOME/escaped" || exit 4\n');
    await queue(t, "H-02");

    const r = await runner(t);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /H-02: blocked - project setup failed: \.\/setup exit 4/);
    assert.equal(existsSync(join(home, "escaped")), false, "the write never reached HOME");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("a symlinked ./setup is never followed: the Ticket is Blocked as not a regular file, and no Worker starts", async () => {
  const t = setup();
  attempts(t, 1);
  const envDir = passingWorker(t);
  const target = join(tempDir("guild-setup-target-"), "target.sh");
  writeFileSync(target, "#!/bin/sh\necho ran > setup-marker\n");
  chmodSync(target, 0o755);
  symlinkSync(target, join(t.fixture.dir, "setup"));
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "symlinked setup");
  await queue(t, "H-02");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - project setup failed: \.\/setup is not a regular file, so it does not run/);
  assert.equal(existsSync(join(envDir, "H-02.json")), false, "no Worker started");
});

test("the private setup command is the fallback when the Project has no ./setup", async () => {
  const t = setup();
  attempts(t, 1);
  passingWorker(t);
  mkdirSync(join(t.state, "projects"), { recursive: true });
  writeFileSync(join(t.state, "projects", "herald.json"), JSON.stringify({ setup: ["sh", "-c", "echo ran > fallback-marker"] }));
  await queue(t, "H-02", "builder", { seamTests: ["test -f fallback-marker"] });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held - /);
});

test("a Project's ./setup is used over the private fallback when both exist", async () => {
  const t = setup();
  attempts(t, 1);
  passingWorker(t);
  mkdirSync(join(t.state, "projects"), { recursive: true });
  writeFileSync(join(t.state, "projects", "herald.json"), JSON.stringify({ setup: ["sh", "-c", "exit 9"] }));
  commitSetup(t, "#!/bin/sh\necho ran > setup-marker\n");
  await queue(t, "H-02", "builder", { seamTests: ["test -f setup-marker"] });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held - /);
});

test("red-on-base runs ./setup in the base checkout: a Seam test the setup makes pass there is not red", async () => {
  const t = setup();
  attempts(t, 1);
  passingWorker(t);
  commitSetup(t, "#!/bin/sh\necho ran > setup-marker\n");
  await queue(t, "H-02", "builder", { redOnBase: true, seamTests: ["test -f setup-marker"] });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /red-on-base/, "the Seam test passed on the base, so red-on-base failed");
  assert.match(r.stdout, /passes on the old code/);
});

test("red-on-base without a ./setup or fallback: a Seam test the branch passes and the base does not is held", async () => {
  const t = setup();
  attempts(t, 1);
  passingWorker(t);
  await queue(t, "H-02", "builder", { redOnBase: true, seamTests: ["test -f src/new.ts"] });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held - /);
});

/** Whether a pid is a live process (a zombie or a missing one is not). */
function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  try {
    return !/\) Z /.test(readFileSync(`/proc/${pid}/stat`, "utf8"));
  } catch {
    return false;
  }
}

test("./setup can use git in the box: it reads and writes the common dir's refs, and cannot write its hooks or config", async () => {
  const t = setup();
  attempts(t, 1);
  passingWorker(t);
  commitSetup(t, [
    "#!/bin/sh",
    "git rev-parse --git-dir >/dev/null || exit 7",
    "git status --porcelain >/dev/null || exit 8",
    'common=$(git rev-parse --git-common-dir) || exit 9',
    "git update-ref refs/guild/setup-probe HEAD || exit 10",
    'touch "$common/hooks/evil" 2>/dev/null && exit 11',
    'echo x >> "$common/config" 2>/dev/null && exit 12',
    "echo ran > setup-marker",
    "",
  ].join("\n"));
  await queue(t, "H-02", "builder", { seamTests: ["test -f setup-marker"] });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held - /, r.stdout);
});

test("a ./setup that leaves a background process behind and exits 0 does not leave it running", async () => {
  const t = setup();
  attempts(t, 1);
  passingWorker(t);
  commitSetup(t, "#!/bin/sh\nsleep 1000 &\necho $! > setup-bg.pid\n");
  await queue(t, "H-02");
  const pidFile = join(t.projects, "herald--H-02", "setup-bg.pid");

  try {
    const r = await runner(t);
    assert.equal(r.code, 0, r.stderr);
    assert.ok(existsSync(pidFile), "the setup wrote its background pid");
    const pid = Number(readFileSync(pidFile, "utf8"));
    assert.equal(running(pid), false, `sleep ${pid} is still running after setup returned`);
  } finally {
    if (existsSync(pidFile)) killRecorded(pidFile);
  }
});

test("red-on-base: with no ./setup in the base, the private fallback runs in the base checkout", async () => {
  const t = setup();
  attempts(t, 1);
  passingWorker(t);
  mkdirSync(join(t.state, "projects"), { recursive: true });
  writeFileSync(join(t.state, "projects", "herald.json"), JSON.stringify({ setup: ["sh", "-c", "echo ran > fallback-marker"] }));
  await queue(t, "H-02", "builder", { redOnBase: true, seamTests: ["test -f fallback-marker"] });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /red-on-base/, "the fallback made the Seam test pass on the base");
  assert.match(r.stdout, /passes on the old code/);
});

test("red-on-base: a ./setup that fails in the base checkout ends the Gate with its reason", async () => {
  const t = setup();
  attempts(t, 1);
  passingWorker(t);
  commitSetup(t, [
    "#!/bin/sh",
    'case "$(pwd -P)" in */base-checkout) echo "base setup broke" >&2; exit 6;; esac',
    "echo ran > setup-marker",
    "",
  ].join("\n"));
  await queue(t, "H-02", "builder", { redOnBase: true, seamTests: ["test -f setup-marker"] });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - the base checkout for red-on-base could not be made: project setup failed: \.\/setup exit 6: base setup broke/);
});

test("red-on-base: a ./setup that hangs in the base checkout is stopped at the Gate timeout and Blocks the Ticket", async () => {
  const t = setup();
  attempts(t, 1);
  passingWorker(t);
  commitSetup(t, [
    "#!/bin/sh",
    'case "$(pwd -P)" in */base-checkout) echo "base setup hangs"; sleep 30;; esac',
    "echo ran > setup-marker",
    "",
  ].join("\n"));
  t.env.GUILD_GATE_STEP_TIMEOUT_MS = "500";
  await queue(t, "H-02", "builder", { redOnBase: true, seamTests: ["test -f setup-marker"] });

  const r = await runBounded(t);
  assert.ok(r !== undefined, "the run ended");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - the base checkout for red-on-base could not be made: project setup failed: \.\/setup timed out after 500 ms: base setup hangs/);
});
