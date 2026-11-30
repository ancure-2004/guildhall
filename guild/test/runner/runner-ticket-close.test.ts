import assert from "node:assert/strict";
import { chmodSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, test } from "../harness.ts";
import { oneAtATime, passingChange, queue, runner, setup, tasksAxi, workerChanges, type Run } from "../runner-setup.ts";

const close = (t: Run, id: string) => runGuild(["ticket", "close", id, "--note", "n"], { env: t.env });

test("ticket close closes a Blocked Ticket and deletes its copy", async () => {
  const t = setup();
  oneAtATime(t);
  await queue(t, "H-02");
  workerChanges(t, passingChange);
  t.fixture.setVerifierExits(1);
  await runner(t);
  const copy = join(t.projects, "herald--H-02");
  assert.equal(existsSync(copy), true);
  const r = await close(t, "H-02");
  assert.equal(r.code, 0, r.stderr);
  assert.equal(existsSync(copy), false);
  assert.doesNotMatch((await runGuild(["today"], { env: t.env })).stdout, /H-02/);
});

test("ticket close closes a held Ticket and deletes its copy", async () => {
  const t = setup();
  oneAtATime(t);
  await queue(t, "H-02");
  workerChanges(t, passingChange);
  await runner(t);
  const copy = join(t.projects, "herald--H-02");
  assert.equal(existsSync(copy), true);
  const r = await close(t, "H-02");
  assert.equal(r.code, 0, r.stderr);
  assert.equal(existsSync(copy), false);
});

test("ticket close refuses a Ready Ticket and a done Ticket, naming the state", async () => {
  const t = setup();
  await queue(t, "H-02");
  tasksAxi(t.env.GUILD_BACKLOG, "hold", "H-02", "--kind", "external", "--reason", "Ready: https://github.com/o/r/pull/1");
  const ready = await close(t, "H-02");
  assert.equal(ready.code, 1);
  assert.match(ready.stderr, /H-02 is ready/);
  tasksAxi(t.env.GUILD_BACKLOG, "done", "H-02");
  const done = await close(t, "H-02");
  assert.match(done.stderr, /H-02 is done/);
});

test("ticket close refuses an in-progress Ticket that no live Runner holds, naming the state", async () => {
  const t = setup();
  await queue(t, "H-02");
  tasksAxi(t.env.GUILD_BACKLOG, "start", "H-02");
  const r = await close(t, "H-02");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /H-02 is in_flight/);
});

test("ticket close leaves the Ticket as it was when its copy cannot be deleted", async (ctx) => {
  const t = setup();
  await queue(t, "H-02");
  const copy = join(t.projects, "herald--H-02");
  t.fixture.git("clone", "-q", t.fixture.dir, copy);
  writeFileSync(join(copy, "x"), "x");
  chmodSync(t.projects, 0o555);
  ctx.after(() => chmodSync(t.projects, 0o755));
  const r = await close(t, "H-02");
  chmodSync(t.projects, 0o755);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /copy could not be removed/);
  assert.equal(existsSync(copy), true);
  assert.match((await runGuild(["today"], { env: t.env })).stdout, /H-02/);
});
