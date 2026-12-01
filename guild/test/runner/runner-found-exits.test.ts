import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test, startGuild, tempDir, until } from "../harness.ts";
import { endedWithin, finalMessage, killRecorded, queue, runner, setup, smallBudget, today } from "../runner-setup.ts";

/** The FOUND item every test here puts in its final message, and how the Project section shows it once filed. */
const ITEM = "Filed on this exit";
const FILED = `${ITEM} (found by Ticket H-02)`;

test("a Worker whose change Blocks it on the fingerprint alarm still has its FOUND items filed", async () => {
  const t = setup();
  await queue(t);
  finalMessage(t, `FOUND (not fixed)\n- ${ITEM}\n`);
  t.env.STUB_TOUCH = join(t.machinery, "roles/builder/builder.md");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - the Home's machinery changed/);
  const { section } = await today(t.env, "herald");
  assert.ok(section.includes(FILED), section);
});

test("a Worker that hits the hard stop still has its FOUND items filed", async () => {
  const t = setup();
  await queue(t);
  smallBudget(t.env, 1);
  t.fixture.setVerifierExits(1);
  t.env.STUB_TOOL_CALLS = "7";
  finalMessage(t, `FOUND (not fixed)\n- ${ITEM}\n`);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - too big, split it/);
  const { section } = await today(t.env, "herald");
  assert.ok(section.includes(FILED), section);
});

test("a Worker that exits with an error after writing its log still has its FOUND items filed", async () => {
  const t = setup();
  await queue(t);
  t.env.STUB_EXIT = "1";
  finalMessage(t, `FOUND (not fixed)\n- ${ITEM}\n`);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: Worker exited 1/);
  const { section } = await today(t.env, "herald");
  assert.ok(section.includes(FILED), section);
});

test("interrupting guild run does not file a Worker's FOUND items: guild is shutting down", async () => {
  const t = setup();
  await queue(t);
  t.env.STUB_HANG = "1";
  t.env.STUB_ENV_DIR = tempDir("guild-stub-env-");
  const pidFile = join(t.env.STUB_ENV_DIR, "H-02.pid");
  finalMessage(t, `FOUND (not fixed)\n- ${ITEM}\n`);

  const run = startGuild(["run"], { env: t.env });
  try {
    assert.ok(await until(() => existsSync(pidFile), 20_000), "the stub Worker started");
    run.child.kill("SIGINT");
    assert.ok((await endedWithin(run.result, 15_000)) !== undefined, "guild run ended");
    const { section } = await today(t.env, "herald");
    assert.ok(!section.includes(FILED), section);
  } finally {
    run.child.kill("SIGKILL");
    killRecorded(pidFile);
  }
});
