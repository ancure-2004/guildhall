/**
 * `guild ticket retry` on a Ticket the Runner had started (P1.4b; found on the Day 6 proof): releasing its Blocked hold alone put it back in
 * flight, so `guild run <id>` refused it as not queued. Through `guild run` with the stub Adapter and a failing Verifier.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, tempDir, test } from "../harness.ts";
import { passingChange, queue, runner, setup, today, workerChanges } from "../runner-setup.ts";

test("a Ticket Blocked after it started is queued again by retry, and guild run takes it", async () => {
  const t = setup();
  await queue(t, "H-02");
  workerChanges(t, passingChange, "H-02");
  t.fixture.setVerifierExits(1);
  const first = await runner(t);
  assert.match(first.stdout, /H-02: blocked/);

  const retry = await runGuild(["ticket", "retry", "H-02"], { env: t.env });
  assert.equal(retry.code, 0, retry.stderr);
  assert.match((await today(t.env, "herald")).section, /queued\s+ticket\s+H-02/);
  const again = await runGuild(["run", "H-02"], { env: t.env });
  assert.doesNotMatch(again.stderr, /is not a queued Ticket/);
  assert.match(again.stdout, /H-02: attempt 1 of 3/);
});

test("retry carries forward open Reviewer must-fix findings into Attempt 1 and archives old review records", async () => {
  const t = setup();
  await queue(t, "H-02");
  workerChanges(t, passingChange, "H-02");
  t.env.STUB_REVIEW = "fix-twice";
  const first = await runner(t);
  assert.equal(first.code, 0, first.stderr);
  assert.match(first.stdout, /H-02: blocked - the Reviewer still asks for changes/);

  const retry = await runGuild(["ticket", "retry", "H-02"], { env: t.env });
  assert.equal(retry.code, 0, retry.stderr);

  const runDir = join(t.state, "runs", "H-02");
  assert.equal(existsSync(join(runDir, "review.json")), false, "old review.json was archived");
  assert.equal(existsSync(join(runDir, "review-1")), false, "old review-1 was archived");
  const previous = readdirSync(runDir).filter((n) => n.startsWith("previous-"));
  assert.equal(previous.length, 1);
  assert.equal(existsSync(join(runDir, previous[0], "review.json")), true);
  assert.equal(existsSync(join(runDir, previous[0], "review-1")), true);

  const envDir = tempDir("guild-retry-envs-");
  t.env.STUB_ENV_DIR = envDir;
  t.env.STUB_REVIEW = "pass";
  const again = await runner(t);
  assert.equal(again.code, 0, again.stderr);
  assert.match(again.stdout, /H-02: held - Reviewed/);

  const attempt1Env = JSON.parse(readFileSync(join(envDir, "H-02.attempt-1.json"), "utf8")) as Record<string, string>;
  assert.ok(attempt1Env.GUILD_MUST_FIX?.endsWith("runs/H-02/attempt-1/must-fix.md"), attempt1Env.GUILD_MUST_FIX);
  const mustFixText = readFileSync(join(envDir, "H-02.attempt-1.mustfix.md"), "utf8");
  assert.match(mustFixText, /second-round issue/);
  assert.equal(existsSync(join(runDir, "retry-must-fix.json")), false, "retry-must-fix.json was consumed");
});
