/**
 * The box's hardening (day-3 ticket 11; ADR 0008), with real bwrap and the Runner: secrets stay out of the box's
 * environment, the private paths and the Home's folders are hidden from Seam tests, Seam tests and red-on-base
 * cannot forge Evidence or follow a link out of the Project, the Worker hooks are written again before every
 * Attempt, and a killed Worker leaves no agy state copy behind.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { endedWithin, passingChange, queue, runner, setup, smallBudget, type Run } from "../runner-setup.ts";
import { test, makeDiff, startGuild, tempDir, type GuildResult, alive, until } from "../harness.ts";

/** A guild.config.json with the given number of Attempts (GUILD_CONFIG reaches the Runner). */
function attempts(t: Run, n: number): void {
  const file = join(tempDir("guild-hardening-config-"), "guild.config.json");
  writeFileSync(file, JSON.stringify({ workers: 1, attempts: n }));
  t.env.GUILD_CONFIG = file;
}

/** The Ticket's own diff for the stub Worker: the passing change. */
function passingDiff(t: Run): void {
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, passingChange));
}

/** A guild run that is stopped after `ms` if it has not ended (a hang is a failed test, not a stuck suite). */
async function runBounded(t: Run, ms = 60_000): Promise<GuildResult | undefined> {
  const run = startGuild(["run"], { env: t.env });
  const r = await endedWithin(run.result, ms);
  if (r === undefined) run.child.kill("SIGKILL");
  return r;
}

test("a Seam test sees no GITHUB_TOKEN or SSH_AUTH_SOCK from the Runner, but still sees PATH and HOME", async () => {
  const t = setup();
  attempts(t, 1);
  t.env.GITHUB_TOKEN = "ghp_secret";
  t.env.SSH_AUTH_SOCK = "/tmp/guild-test-agent.sock";
  await queue(t, "H-02", "builder", { seamTests: ['test -z "${GITHUB_TOKEN:-}" && test -z "${SSH_AUTH_SOCK:-}" && test -n "$PATH" && test -n "$HOME"'] });
  passingDiff(t);
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
  assert.doesNotMatch(r.stdout, /failed at Seam tests/);
});

test("a Seam test cannot read ~/.ssh, ~/.netrc, the Home's cards, ABOUT_ME.md or state, but commits and reads its worktree", async () => {
  const t = setup();
  attempts(t, 1);
  const root = dirname(t.state);
  const home = join(root, "home");
  mkdirSync(join(home, ".ssh"), { recursive: true });
  writeFileSync(join(home, ".ssh", "id_test"), "PRIVATE KEY\n");
  writeFileSync(join(home, ".netrc"), "machine example password SECRET\n");
  mkdirSync(join(root, "cards"), { recursive: true });
  writeFileSync(join(root, "cards", "planted.md"), "SECRET\n");
  writeFileSync(join(root, "ABOUT_ME.md"), "SECRET\n");
  t.env.HOME = home;
  await queue(t, "H-02", "builder", {
    seamTests: [
      'test ! -e "$HOME/.ssh/id_test"',
      'test ! -s "$HOME/.netrc"',
      `test ! -e '${join(root, "cards", "planted.md")}'`,
      `test ! -s '${join(root, "ABOUT_ME.md")}'`,
      "test -f src/a.ts",
      'git -c user.name=guild -c user.email=guild@example.invalid commit -q --allow-empty -m box-commit',
    ],
  });
  passingDiff(t);
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
  assert.doesNotMatch(r.stdout, /failed at Seam tests/);
});

test("a Seam test cannot write into the Attempt's Evidence folder", async () => {
  const t = setup();
  attempts(t, 1);
  const forged = join(t.evidence, "H-02", "attempt-1", "forged.txt");
  await queue(t, "H-02", "builder", { seamTests: [`echo forged > '${forged}'`] });
  passingDiff(t);
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: attempt 1 failed at Seam tests/);
  assert.equal(existsSync(forged), false, "the Seam test did not forge the Evidence");
});

test("red-on-base does not follow a symlink in the branch's test file, and the Ticket is held", async () => {
  const t = setup();
  attempts(t, 1);
  await queue(t, "H-02", "builder", { redOnBase: true, seamTests: ["test -L src/test_x.py"] });
  t.env.STUB_QUEUE_FOR = "H-02";
  t.env.STUB_QUEUE_CMD = "mkfifo fifo";
  const patch = ["diff --git a/src/test_x.py b/src/test_x.py", "new file mode 120000", "--- /dev/null", "+++ b/src/test_x.py", "@@ -0,0 +1 @@", "+../fifo", "\\ No newline at end of file", ""].join("\n");
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), patch);
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended instead of hanging on the symlink");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
});

test("the switched-off check does not read an untracked symlink, and the Ticket is held", async () => {
  const t = setup();
  attempts(t, 1);
  await queue(t, "H-02", "builder", { seamTests: ["true"] });
  t.env.STUB_QUEUE_FOR = "H-02";
  t.env.STUB_QUEUE_CMD = "mkfifo fifo && ln -s ../fifo src/new.ts";
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, { "src/other.ts": "export const o = 3;\n" }));
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended instead of hanging on the untracked symlink");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
});

test("the Worker hooks are written again before every Attempt: a Worker that blanks them in Attempt 1 leaves Attempt 2 the full file", async () => {
  const t = setup();
  attempts(t, 2);
  const cfg = join(tempDir("guild-cfg-"), "guild.config.json");
  writeFileSync(cfg, '{"adapter":"agy","attempts":2}\n');
  t.env.GUILD_CONFIG = cfg;
  await queue(t, "H-02", "builder", { seamTests: ["false"] });
  t.env.STUB_ENV_DIR = tempDir("guild-hooks-env-");
  t.env.STUB_BLANK = join(t.projects, "herald--H-02", ".agents", "hooks.json");
  t.env.STUB_TOUCH_FOR = "H-02";
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const first = readFileSync(join(t.env.STUB_ENV_DIR, "H-02.attempt-1.hooks.json"), "utf8");
  const second = readFileSync(join(t.env.STUB_ENV_DIR, "H-02.attempt-2.hooks.json"), "utf8");
  assert.ok(first.includes("guild"), "Attempt 1 starts with the Rails");
  assert.equal(second, first, "Attempt 2 starts with the Rails again");
});

test("a Worker hard-stopped while it holds the agy copy leaves no gemini folder behind", async () => {
  const t = setup();
  t.fixture.setVerifierExits(1);
  await queue(t);
  smallBudget(t.env, 1);
  t.env.GUILD_HARD_STOP_GRACE_MS = "500";
  t.env.STUB_TOOL_CALLS = "7";
  t.env.STUB_HANG = "1";
  t.env.STUB_LEAVE_GEMINI = "1";
  t.env.STUB_ENV_DIR = tempDir("guild-gemini-env-");
  const pidFile = join(t.env.STUB_ENV_DIR, "H-02.pid");
  const run = startGuild(["run"], { env: t.env });
  try {
    const r = await endedWithin(run.result, 20_000);
    assert.ok(r !== undefined, "guild run ended");
    assert.match(r.stdout, /H-02: blocked - too big, split it/);
    assert.equal(existsSync(join(t.state, "runs", "H-02", "attempt-1", "gemini", "x")), false, "the copy is gone");
    assert.equal(existsSync(join(t.state, "runs", "H-02", "attempt-1", "gemini")), false, "the gemini folder is gone");
    assert.equal(existsSync(join(t.state, "runs", "H-02", "attempt-1", "agy-login")), false, "the login copy is gone");
  } finally {
    run.child.kill("SIGKILL");
    if (existsSync(pidFile)) {
      const pid = Number(readFileSync(pidFile, "utf8"));
      if (alive(pid)) process.kill(pid, "SIGKILL");
      await until(() => !alive(pid), 2_000);
    }
    rmSync(join(t.state, "runs", "H-02", "attempt-1", "gemini"), { recursive: true, force: true });
  }
});
