import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GUILD_BIN, runGuild, tempDir } from "./harness.ts";
import { outcomes, passingChange, queue, runner, setup, tasksAxi, today, workerChanges } from "./runner-setup.ts";

test("a Ticket left in flight by a stopped Runner is Blocked with that reason, and its outcome is written", async () => {
  const t = setup();
  await queue(t);
  tasksAxi(t.env.GUILD_BACKLOG, "start", "H-02");

  const r = await runGuild(["run"], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
  const reason = "the Runner stopped while this Ticket was in flight; its worktree and branch are kept";
  assert.match(r.stdout, new RegExp(`H-02: blocked - ${reason}`));
  const board = await today(t.env, "herald");
  assert.match(board.section, /blocked +ticket +H-02/);
  assert.ok(board.section.includes(`      Blocked: ${reason}\n`), board.section);
  const lines = outcomes(t);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].state, "blocked");
  assert.equal(lines[0].reason, reason);
});

test("a Backlog hold that fails does not stop the queue: the outcome line carries the error and the next Ticket runs", async () => {
  const t = setup();
  await queue(t, "H-02");
  await queue(t, "H-03");
  workerChanges(t, passingChange, "H-02");
  const shim = join(tempDir("guild-shim-"), "tasks-axi");
  writeFileSync(shim, `#!/bin/sh\nif [ "$1" = hold ] && [ "$2" = H-02 ]; then echo "error: forced hold failure" >&2; exit 1; fi\nexec tasks-axi "$@"\n`);
  chmodSync(shim, 0o755);

  const r = await runGuild(["run"], { env: { ...t.env, GUILD_TASKS_AXI: shim } });
  assert.equal(r.code, 0, r.stderr);
  const lines = outcomes(t);
  assert.equal(lines.length, 2);
  /** Both Tickets run at once (workers 2), so the outcome lines come in finishing order: find each by its Ticket. */
  const byTicket = (id: string) => lines.find((l) => l.ticket === id);
  assert.match(String(byTicket("H-02")?.reason), /recording the end failed: .*forced hold failure/);
  assert.equal(byTicket("H-03")?.state, "held");
});

test("a Worker and the Verifier get none of the Runner's GUILD_ keys, only what their step adds", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  const envDir = tempDir("guild-envs-");
  t.env.STUB_ENV_DIR = envDir;

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const worker = JSON.parse(readFileSync(join(envDir, "H-02.json"), "utf8")) as Record<string, string>;
  assert.equal(worker.GUILD_BACKLOG, undefined);
  assert.equal(worker.GUILD_PROJECTS_DIR, undefined);
  assert.equal(worker.GUILD_EVIDENCE, undefined);
  assert.equal(worker.GUILD_ADAPTER, undefined);
  assert.equal(worker.GUILD_ROLE, "builder");
  assert.ok(worker.GUILD_STATE?.endsWith("runs/H-02/attempt-1/state"), worker.GUILD_STATE);
  assert.ok(worker.STUB_DIFF_DIR, "test-only STUB_ variables pass through");

  const verifier = readFileSync(join(t.evidence, "H-02", "attempt-1", "env.txt"), "utf8");
  assert.doesNotMatch(verifier, /^GUILD_/m);
  assert.doesNotMatch(verifier, /^GUILD_BACKLOG=/m);
  assert.ok(verifier.includes("VERIFY_BASE="));
});

test("a Ticket queued while the Runner works another is picked up, and both end held", async () => {
  const t = setup();
  await queue(t, "H-02");
  const file3 = join(t.state, "tickets", "herald", "H-03.md");
  writeFileSync(file3, `---\nproject: herald\nrole: builder\nplaybook: feature\nmodel: gemini-3.8-flash-low\nred-on-base: no\n---\n# H-03: Second\nfree text\n`);
  workerChanges(t, passingChange);
  t.env.STUB_QUEUE_FOR = "H-02";
  t.env.STUB_QUEUE_CMD = `GUILD_STATE=${t.state} GUILD_BACKLOG=${t.env.GUILD_BACKLOG} ${process.execPath} ${GUILD_BIN} ticket add ${file3}`;

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
  assert.match(r.stdout, /H-03: held/);
  const board = await today(t.env, "herald");
  assert.match(board.section, /held +ticket +H-02/);
  assert.match(board.section, /held +ticket +H-03/);
  assert.equal(outcomes(t).length, 2);
});

test("guild today does not count a pid that is alive but is not a guild process", async () => {
  const t = setup();
  mkdirSync(t.state, { recursive: true });
  const sleeper = spawn("sleep", ["30"]);
  try {
    writeFileSync(join(t.state, "runner.json"), JSON.stringify({ pid: sleeper.pid, startedAt: "2026-11-25T00:00:00.000Z", inFlight: ["H-02"] }));
    const r = await runGuild(["today"], { env: t.env });
    assert.match(r.stdout, /^Runner: not running$/m);
  } finally {
    sleeper.kill();
  }
});
