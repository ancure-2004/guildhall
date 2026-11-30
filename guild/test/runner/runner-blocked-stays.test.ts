import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, runGuild, tempDir } from "../harness.ts";
import { outcomes, queue, setup, tasksAxi, today, workerChanges, passingChange, type Run } from "../runner-setup.ts";

/** A tasks-axi stand-in whose `hold` for H-02 does `holdBody` (the rest goes to the real one). */
function holdShim(holdBody: string): string {
  const shim = join(tempDir("guild-shim-"), "tasks-axi");
  writeFileSync(shim, `#!/bin/sh\nif [ "$1" = hold ] && [ "$2" = H-02 ]; then ${holdBody}; fi\nexec tasks-axi "$@"\n`);
  chmodSync(shim, 0o755);
  return shim;
}

/** Plant the start marker a Runner leaves when it starts a Ticket that already has `n` outcome lines. */
function plantStart(t: Run, id: string, n: number): void {
  const dir = join(t.state, "runs", id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "started.json"), JSON.stringify({ outcomes: n }) + "\n");
}

test("a Ticket whose end was recorded but whose hold failed gets its own hold back on the next run, not the stranded reason", async () => {
  const t = setup();
  await queue(t, "H-02");
  workerChanges(t, passingChange, "H-02");
  const first = await runGuild(["run"], { env: { ...t.env, GUILD_TASKS_AXI: holdShim('echo "error: forced hold failure" >&2; exit 1') } });
  assert.equal(first.code, 0, first.stderr);
  assert.equal(outcomes(t).length, 1);

  for (let i = 0; i < 2; i++) {
    const r = await runGuild(["run"], { env: t.env });
    assert.equal(r.code, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /H-02: blocked/);
  }
  const board = await today(t.env, "herald");
  assert.doesNotMatch(board.section, /Runner stopped while/);
  assert.match(board.section, /held +ticket +H-02/);
  assert.doesNotMatch(board.section, /recording the end failed/);
  assert.equal(outcomes(t).length, 1, "no second outcome line");
});

test("an old failed-hold end never masks a later stranded run of the same Ticket", async () => {
  const t = setup();
  await queue(t, "H-02");
  workerChanges(t, passingChange, "H-02");
  await runGuild(["run"], { env: { ...t.env, GUILD_TASKS_AXI: holdShim('echo "error: forced hold failure" >&2; exit 1') } });
  assert.equal(outcomes(t).length, 1);
  /** Run 2 started the Ticket again (one line already in the log) and was killed: no new line came after that start. */
  plantStart(t, "H-02", 1);
  const r = await runGuild(["run"], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - the Runner stopped while this Ticket was in flight/);
  assert.equal(outcomes(t).length, 2);
});

test("a Runner killed hard right after a Ticket's end was recorded (hold lost) restores the end, not the stranded reason", async () => {
  const t = setup();
  await queue(t, "H-02");
  workerChanges(t, passingChange, "H-02");
  const notifier = join(tempDir("guild-kill-"), "notify.sh");
  writeFileSync(notifier, "#!/bin/sh\nkill -9 $PPID\n");
  chmodSync(notifier, 0o755);
  const first = await runGuild(["run"], { env: { ...t.env, GUILD_TASKS_AXI: holdShim("exit 0"), GUILD_NOTIFY: notifier } });
  assert.notEqual(first.code, 0, "the Runner was killed");
  assert.equal(outcomes(t).length, 1);
  const reason = String(outcomes(t)[0]?.reason);

  for (let i = 0; i < 2; i++) {
    const r = await runGuild(["run"], { env: t.env });
    assert.equal(r.code, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /Runner stopped while/);
  }
  const board = await today(t.env, "herald");
  assert.ok(board.section.includes(reason), board.section);
  assert.equal(outcomes(t).length, 1);
});

test("a Ticket really left in flight is marked once; held, Blocked and Ready Tickets stay as they are", async () => {
  const t = setup();
  for (const id of ["H-02", "H-03", "H-04", "H-05"]) await queue(t, id);
  tasksAxi(t.env.GUILD_BACKLOG, "start", "H-02");
  for (const id of ["H-03", "H-04", "H-05"]) tasksAxi(t.env.GUILD_BACKLOG, "start", id);
  tasksAxi(t.env.GUILD_BACKLOG, "hold", "H-03", "--kind", "captain", "--reason", "Blocked: needs a different plan");
  tasksAxi(t.env.GUILD_BACKLOG, "hold", "H-04", "--kind", "external", "--reason", "Ready: https://example.test/pr/1");
  tasksAxi(t.env.GUILD_BACKLOG, "hold", "H-05", "--kind", "parked", "--reason", "held for the Master");
  for (let i = 0; i < 2; i++) {
    const r = await runGuild(["run"], { env: t.env });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(/H-02: blocked/.test(r.stdout), i === 0, r.stdout);
    assert.doesNotMatch(r.stdout, /H-0[345]: blocked/);
  }
  const board = await today(t.env, "herald");
  assert.ok(board.section.includes("Blocked: needs a different plan\n"), board.section);
  assert.match(board.section, /ready +ticket +H-04/);
  assert.equal(outcomes(t).filter((l) => l.ticket === "H-02").length, 1);
  assert.equal(outcomes(t).filter((l) => l.ticket !== "H-02").length, 0);
});
