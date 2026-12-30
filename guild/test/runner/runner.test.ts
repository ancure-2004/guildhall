import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runSync, test, startGuild, runGuild, tempDir } from "../harness.ts";
import { outcomes, passingChange, queue, runner, setup, today, workerChanges } from "../runner-setup.ts";

test("a queued Ticket whose stub diff passes ends held with the note, its branch holds the diff, and one outcome line is written", async () => {
  const t = setup();
  const cfg = join(tempDir("guild-cfg-"), "guild.config.json");
  writeFileSync(cfg, '{"adapter":"agy"}\n');
  t.env.GUILD_CONFIG = cfg;
  await queue(t);
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: copy /);
  assert.match(r.stdout, /H-02: Worker exited 0/);
  assert.match(r.stdout, /H-02: Verifier exit 0/);
  assert.match(r.stdout, /H-02: held - Reviewed; the Project has no origin remote, so no PR is opened/);

  assert.equal(t.fixture.git("-C", join(t.projects, "herald--H-02"), "show", "feat/add-a-constant-h-02:src/new.ts"), "export const n = 2;");

  const board = await today(t.env, "herald");
  assert.match(board.section, /held +ticket +H-02 +H-02: Add a constant/);
  assert.match(board.section, /^ {6}Reviewed; the Project has no origin remote, so no PR is opened$/m);

  const lines = outcomes(t);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].ticket, "H-02");
  assert.equal(lines[0].project, "herald");
  assert.equal(lines[0].role, "builder");
  assert.equal(lines[0].model, "gemini-4-hydrogen-low");
  assert.equal(lines[0].attempts, 1);
  assert.deepEqual(lines[0].verifierExits, [0]);
  assert.equal(lines[0].state, "held");
  assert.equal(lines[0].reason, "Reviewed; the Project has no origin remote, so no PR is opened");
});

test("the Verifier sees VERIFY_BASE and VERIFY_EVIDENCE_DIR, and its Evidence lands in evidence/<ticket>/attempt-<n>/", async () => {
  const t = setup();
  const cfg = join(tempDir("guild-cfg-"), "guild.config.json");
  writeFileSync(cfg, '{"adapter":"agy"}\n');
  t.env.GUILD_CONFIG = cfg;
  await queue(t);
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const dir = join(t.evidence, "H-02", "attempt-1");
  const env = readFileSync(join(dir, "env.txt"), "utf8");
  assert.ok(env.includes(`VERIFY_BASE=${t.fixture.baseSha}\n`), env);
  assert.ok(env.includes(`VERIFY_EVIDENCE_DIR=${dir}/\n`), env);
});

test("the Ticket's copy has the Worker hooks file, git status there is clean, and the copy is kept after the run", async () => {
  const t = setup();
  const cfg = join(tempDir("guild-cfg-"), "guild.config.json");
  writeFileSync(cfg, '{"adapter":"agy"}\n');
  t.env.GUILD_CONFIG = cfg;
  await queue(t);
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const wt = join(t.projects, "herald--H-02");
  const hooks = JSON.parse(readFileSync(join(wt, ".agents/hooks.json"), "utf8")) as Record<string, unknown>;
  assert.ok(hooks.guild !== undefined);
  const status = runSync("git", ["-C", wt, "status", "--porcelain"], { encoding: "utf8" });
  assert.equal(status.stdout, "");
  assert.ok(existsSync(join(wt, "src/new.ts")));
});

test("guild today shows the Runner and the Ticket live during a run, and not running after", async () => {
  const t = setup();
  const cfg = join(tempDir("guild-cfg-"), "guild.config.json");
  writeFileSync(cfg, '{"adapter":"agy"}\n');
  t.env.GUILD_CONFIG = cfg;
  await queue(t);
  workerChanges(t, passingChange);
  const go = join(tempDir("guild-go-"), "go");
  const running = startGuild(["run"], { env: { ...t.env, STUB_WAIT_FILE: go } });

  let during = "";
  let r;
  try {
    for (let i = 0; i < 200 && !/in flight: H-02/.test(during); i++) {
      await new Promise((done) => setTimeout(done, 100));
      during = (await runGuild(["today"], { env: t.env })).stdout;
    }
    assert.match(during, /^Runner: running since \d\d:\d\d \(pid \d+\), in flight: H-02$/m);
    assert.match(during, /in flight +ticket +H-02/);
  } finally {
    writeFileSync(go, "");
    r = await running.result;
  }
  assert.equal(r.code, 0, r.stderr);
  const after = await runGuild(["today"], { env: t.env });
  assert.match(after.stdout, /^Runner: not running$/m);
});

test("guild today reads a planted runner.json: a live pid is running, a dead pid is not running", async () => {
  const t = setup();
  const runnerFile = join(t.state, "runner.json");
  mkdirSync(t.state, { recursive: true });
  writeFileSync(runnerFile, JSON.stringify({ pid: process.pid, startedAt: "2026-11-25T00:00:00.000Z", inFlight: ["H-02"] }));
  const live = await runGuild(["today"], { env: t.env });
  assert.match(live.stdout, new RegExp(`^Runner: running since \\d\\d:\\d\\d \\(pid ${process.pid}\\), in flight: H-02$`, "m"));

  const dead = runSync(process.execPath, ["-e", ""]).pid;
  writeFileSync(runnerFile, JSON.stringify({ pid: dead, startedAt: "2026-11-25T00:00:00.000Z", inFlight: ["H-02"] }));
  const stale = await runGuild(["today"], { env: t.env });
  assert.match(stale.stdout, /^Runner: not running$/m);
});

test("a Verifier exit 1 on every Attempt ends the Ticket blocked after three, its copy kept", async () => {
  const t = setup();
  const cfg = join(tempDir("guild-cfg-"), "guild.config.json");
  writeFileSync(cfg, '{"adapter":"agy"}\n');
  t.env.GUILD_CONFIG = cfg;
  await queue(t);
  workerChanges(t, passingChange);
  t.fixture.setVerifierExits(1);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: Verifier exit 1/);
  assert.match(r.stdout, /H-02: blocked - 3 Attempts failed; last: Verifier: exit 1/);
  const board = await today(t.env, "herald");
  assert.match(board.section, /blocked +ticket +H-02/);
  assert.match(board.section, /^ {6}Blocked: 3 Attempts failed; last: Verifier: exit 1; Evidence: /m);
  assert.ok(existsSync(join(t.projects, "herald--H-02", "src/new.ts")));
  const lines = outcomes(t);
  assert.equal(lines[0].state, "blocked");
  assert.match(String(lines[0].reason), /^3 Attempts failed; last: Verifier: exit 1; Evidence: .*H-02\/attempt-3$/);
  assert.deepEqual(lines[0].verifierExits, [1, 1, 1]);
});

test("a change outside the Role's allowed files fails each Attempt at the scope check, and ./verify never runs", async () => {
  const t = setup();
  const cfg = join(tempDir("guild-cfg-"), "guild.config.json");
  writeFileSync(cfg, '{"adapter":"agy"}\n');
  t.env.GUILD_CONFIG = cfg;
  await queue(t);
  workerChanges(t, { "eslint.config.js": "export default [];\n" });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - 3 Attempts failed; last: allowed files and lint: the Gate refused: .*eslint\.config\.js/);
  assert.equal(existsSync(join(t.evidence, "H-02")), false);
  const lines = outcomes(t);
  assert.equal(lines[0].state, "blocked");
  assert.equal(lines[0].attempts, 3);
  assert.deepEqual(lines[0].verifierExits, []);
});

test("a Project with no ./verify ends the Ticket blocked", async () => {
  const t = setup();
  const cfg = join(tempDir("guild-cfg-"), "guild.config.json");
  writeFileSync(cfg, '{"adapter":"agy"}\n');
  t.env.GUILD_CONFIG = cfg;
  await queue(t);
  t.fixture.git("rm", "-q", "verify");
  t.fixture.git("commit", "-q", "-m", "drop verify");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - the Project has no \.\/verify/);
});

test("guild run with nothing queued says so and exits 0", async () => {
  const t = setup();
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout, "Nothing queued.\n");
});

test("guild run for an id that is not a queued Ticket is refused with exit 1", async () => {
  const t = setup();
  const cfg = join(tempDir("guild-cfg-"), "guild.config.json");
  writeFileSync(cfg, '{"adapter":"agy"}\n');
  t.env.GUILD_CONFIG = cfg;
  await queue(t);
  const r = await runner(t, ["H-99"]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /H-99 is not a queued Ticket/);
});

test("guild run <id> runs only that Ticket and leaves the other queued", async () => {
  const t = setup();
  await queue(t, "H-02");
  await queue(t, "H-03");

  const r = await runner(t, ["H-03"]);
  assert.equal(r.code, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /H-02/);
  const board = await today(t.env, "herald");
  assert.match(board.section, /queued +ticket +H-02/);
  assert.match(board.section, /held +ticket +H-03/);
});

test("a branch that already exists blocks the Ticket, and nothing is reused or deleted", async () => {
  const t = setup();
  const cfg = join(tempDir("guild-cfg-"), "guild.config.json");
  writeFileSync(cfg, '{"adapter":"agy"}\n');
  t.env.GUILD_CONFIG = cfg;
  await queue(t);
  t.fixture.git("branch", "feat/add-a-constant-h-02");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - branch feat\/add-a-constant-h-02 already exists/);
  assert.equal(existsSync(join(t.projects, "herald--H-02")), false);
  assert.equal(t.fixture.git("rev-parse", "--verify", "feat/add-a-constant-h-02").length, 40);
});

test("a failing Project setup command blocks the Ticket with the setup reason", async () => {
  const t = setup();
  const cfg = join(tempDir("guild-cfg-"), "guild.config.json");
  writeFileSync(cfg, '{"adapter":"agy"}\n');
  t.env.GUILD_CONFIG = cfg;
  await queue(t);
  mkdirSync(join(t.state, "projects"), { recursive: true });
  writeFileSync(join(t.state, "projects", "herald.json"), JSON.stringify({ setup: ["sh", "-c", "exit 3"] }));

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - project setup failed: exit 3/);
});

