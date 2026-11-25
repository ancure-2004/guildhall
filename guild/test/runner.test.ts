import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createFixtureProject, makeDiff, runGuild, startGuild, stubAdapterCommand, tempDir, type FixtureProject } from "./harness.ts";

type Run = {
  state: string;
  projects: string;
  evidence: string;
  diffs: string;
  fixture: FixtureProject;
  env: Record<string, string>;
};

/** Temp state, Backlog, Projects and Evidence folders, and a fixture Project named herald. */
function setup(): Run {
  const root = tempDir("guild-run-");
  const state = join(root, "state");
  const projects = join(root, "projects");
  const evidence = join(root, "evidence");
  const diffs = join(root, "diffs");
  mkdirSync(projects, { recursive: true });
  mkdirSync(diffs, { recursive: true });
  const fixture = createFixtureProject({ files: { "src/a.ts": "export const a = 1;\n" } });
  symlinkSync(fixture.dir, join(projects, "herald"));
  const env = {
    GUILD_STATE: state,
    GUILD_BACKLOG: join(root, "backlog.md"),
    GUILD_PROJECTS_DIR: projects,
    GUILD_EVIDENCE: evidence,
    GUILD_ADAPTER: stubAdapterCommand(),
    STUB_DIFF_DIR: diffs,
  };
  return { state, projects, evidence, diffs, fixture, env };
}

/** Queue a Ticket through `guild ticket add`, from a Ticket file in the state folder. */
async function queue(t: Run, id = "H-02", role = "builder"): Promise<void> {
  const file = join(t.state, "tickets", "herald", `${id}.md`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    file,
    `---\nproject: herald\nrole: ${role}\nplaybook: feature\nmodel: gemini-3.8-flash-low\nred-on-base: no\n---\n# ${id}: Add a constant\nfree text\n`,
  );
  const add = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(add.code, 0, add.stderr);
}

/** Give the stub Adapter a diff for one Ticket: what the Worker "changes". */
function workerChanges(t: Run, files: Record<string, string>, id = "H-02"): void {
  writeFileSync(join(t.diffs, `${id}.diff`), makeDiff(t.fixture, files));
}

const passingChange = { "src/new.ts": "export const n = 2;\n" };

function runner(t: Run, args: string[] = []) {
  return runGuild(["run", ...args], { env: t.env });
}

/** guild today's output, and the section of one Project. */
async function today(env: Record<string, string>, project: string): Promise<{ all: string; section: string }> {
  const r = await runGuild(["today"], { env });
  assert.equal(r.code, 0, r.stderr);
  const section = r.stdout.split(/^(?=\S)/m).find((s) => s.startsWith(`${project}\n`)) ?? "";
  return { all: r.stdout, section };
}

function outcomes(t: Run): Array<Record<string, unknown>> {
  const file = join(t.state, "outcomes.jsonl");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l !== "")
    .map((l) => JSON.parse(l) as Record<string, unknown>);
}

test("a queued Ticket whose stub diff passes ends held with the note, its branch holds the diff, and one outcome line is written", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: worktree /);
  assert.match(r.stdout, /H-02: Worker exited 0/);
  assert.match(r.stdout, /H-02: Verifier exit 0/);
  assert.match(r.stdout, /H-02: held - Gate passed; Reviewer and PR come on Day 4/);

  assert.equal(t.fixture.git("show", "guild/H-02:src/new.ts"), "export const n = 2;");

  const board = await today(t.env, "herald");
  assert.match(board.section, /held +ticket +H-02 +H-02: Add a constant/);
  assert.match(board.section, /^ {6}Gate passed; Reviewer and PR come on Day 4$/m);

  const lines = outcomes(t);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].ticket, "H-02");
  assert.equal(lines[0].project, "herald");
  assert.equal(lines[0].role, "builder");
  assert.equal(lines[0].model, "gemini-3.8-flash-low");
  assert.equal(lines[0].attempts, 1);
  assert.deepEqual(lines[0].verifierExits, [0]);
  assert.equal(lines[0].state, "held");
  assert.equal(lines[0].reason, "Gate passed; Reviewer and PR come on Day 4");
});

test("the Verifier sees VERIFY_BASE and VERIFY_EVIDENCE_DIR, and its Evidence lands in evidence/<ticket>/", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const dir = join(t.evidence, "H-02");
  const env = readFileSync(join(dir, "env.txt"), "utf8");
  assert.ok(env.includes(`VERIFY_BASE=${t.fixture.baseSha}\n`), env);
  assert.ok(env.includes(`VERIFY_EVIDENCE_DIR=${dir}/\n`), env);
});

test("the worktree has the Worker hooks file, git status there is clean, and the worktree is kept after the run", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const wt = join(t.projects, "herald--H-02");
  const hooks = JSON.parse(readFileSync(join(wt, ".agents/hooks.json"), "utf8")) as Record<string, unknown>;
  assert.ok(hooks.guild !== undefined);
  const status = spawnSync("git", ["-C", wt, "status", "--porcelain"], { encoding: "utf8" });
  assert.equal(status.stdout, "");
  assert.ok(existsSync(join(wt, "src/new.ts")));
});

test("guild today shows the Runner and the Ticket live during a run, and not running after", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  const go = join(tempDir("guild-go-"), "go");
  const running = startGuild(["run"], { env: { ...t.env, STUB_WAIT_FILE: go } });

  let during = "";
  for (let i = 0; i < 200 && !/in flight: H-02/.test(during); i++) {
    await new Promise((done) => setTimeout(done, 100));
    during = (await runGuild(["today"], { env: t.env })).stdout;
  }
  assert.match(during, /^Runner: running \(pid \d+\), in flight: H-02$/m);
  assert.match(during, /in flight +ticket +H-02/);

  writeFileSync(go, "");
  const r = await running.result;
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
  assert.ok(live.stdout.includes(`Runner: running (pid ${process.pid}), in flight: H-02\n`), live.stdout);

  const dead = spawnSync(process.execPath, ["-e", ""]).pid;
  writeFileSync(runnerFile, JSON.stringify({ pid: dead, startedAt: "2026-11-25T00:00:00.000Z", inFlight: ["H-02"] }));
  const stale = await runGuild(["today"], { env: t.env });
  assert.match(stale.stdout, /^Runner: not running$/m);
});

test("a Verifier exit 1 ends the Ticket blocked with the reason, its worktree kept", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  t.fixture.setVerifierExits(1);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: Verifier exit 1/);
  assert.match(r.stdout, /H-02: blocked - Verifier exit 1/);
  const board = await today(t.env, "herald");
  assert.match(board.section, /blocked +ticket +H-02/);
  assert.match(board.section, /^ {6}Blocked: Verifier exit 1$/m);
  assert.ok(existsSync(join(t.projects, "herald--H-02", "src/new.ts")));
  const lines = outcomes(t);
  assert.equal(lines[0].state, "blocked");
  assert.equal(lines[0].reason, "Verifier exit 1");
  assert.deepEqual(lines[0].verifierExits, [1]);
});

test("a change outside the Role's allowed files ends the Ticket blocked by the scope check, and ./verify never runs", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, { "eslint.config.js": "export default [];\n" });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - the Gate refused: .*eslint\.config\.js/);
  assert.equal(existsSync(join(t.evidence, "H-02", "env.txt")), false);
  const lines = outcomes(t);
  assert.equal(lines[0].state, "blocked");
  assert.deepEqual(lines[0].verifierExits, []);
});

test("a Project with no ./verify ends the Ticket blocked", async () => {
  const t = setup();
  await queue(t);
  t.fixture.git("rm", "-q", "verify");
  t.fixture.git("commit", "-q", "-m", "drop verify");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - the Project has no \.\/verify/);
});

test("guild run without GUILD_ADAPTER is refused with exit 1", async () => {
  const t = setup();
  await queue(t);
  const r = await runGuild(["run"], { env: { ...t.env, GUILD_ADAPTER: "" } });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /no Adapter yet: the real agy Adapter comes in Day 3 ticket 11; set GUILD_ADAPTER/);
});

test("guild run with nothing queued says so and exits 0", async () => {
  const t = setup();
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout, "Nothing queued.\n");
});

test("guild run for an id that is not a queued Ticket is refused with exit 1", async () => {
  const t = setup();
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
  await queue(t);
  t.fixture.git("branch", "guild/H-02");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - branch guild\/H-02 already exists/);
  assert.equal(existsSync(join(t.projects, "herald--H-02")), false);
  assert.equal(t.fixture.git("rev-parse", "--verify", "guild/H-02").length, 40);
});

test("a failing Project setup command blocks the Ticket with the setup reason", async () => {
  const t = setup();
  await queue(t);
  mkdirSync(join(t.state, "projects"), { recursive: true });
  writeFileSync(join(t.state, "projects", "herald.json"), JSON.stringify({ setup: ["sh", "-c", "exit 3"] }));

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - project setup failed: exit 3/);
});
