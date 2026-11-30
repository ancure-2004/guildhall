import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runSync, test, runGuild, startGuild, tempDir, type GuildResult } from "../harness.ts";
import { outcomes, passingChange, queue, runner, setup, workerChanges, type Run } from "../runner-setup.ts";

/** A ./verify that appends "<ns> start <ticket>" and "<ns> end <ticket>" to verifier-marks.log in its own Evidence folder around a 0.3 s sleep (a Box writes nothing else the Tickets share; verifierMarks merges the folders by time). */
const RECORDING_VERIFIER = `#!/bin/sh
cd "$(dirname "$0")" || exit 2
ticket=$(basename "$(dirname "\${VERIFY_EVIDENCE_DIR%/}")")
echo "$(date +%s%N) start $ticket" >> "$VERIFY_EVIDENCE_DIR/verifier-marks.log"
sleep 0.3
echo "$(date +%s%N) end $ticket" >> "$VERIFY_EVIDENCE_DIR/verifier-marks.log"
exit 0
`;

/** A ./verify that waits until the file $STUB_VERIFY_RELEASE exists, so a test can hold the Verifier as long as it needs. */
const HOLDING_VERIFIER = `#!/bin/sh
cd "$(dirname "$0")" || exit 2
while [ ! -f "$STUB_VERIFY_RELEASE" ]; do sleep 0.1; done
exit 0
`;

/** Every Ticket's Verifier marks (RECORDING_VERIFIER) from its Evidence folders, in time order, as "start <ticket>" and "end <ticket>" lines. */
function verifierMarks(t: Run): string {
  const marks: string[] = [];
  for (const ticket of readdirSync(t.evidence)) {
    for (const attempt of readdirSync(join(t.evidence, ticket))) {
      const file = join(t.evidence, ticket, attempt, "verifier-marks.log");
      if (existsSync(file)) marks.push(...readFileSync(file, "utf8").split("\n").filter((l) => l !== ""));
    }
  }
  return marks.sort((a, b) => Number(a.split(" ")[0]) - Number(b.split(" ")[0])).map((m) => m.split(" ").slice(1).join(" ")).join("\n");
}

/** Commit a new ./verify on the Project's main (Ticket copies are cloned from main, so they get it), keeping its executable bit. */
function commitVerifier(t: Run, script: string): void {
  t.fixture.write("verify", script);
  t.fixture.git("commit", "-aq", "-m", "test Verifier");
}

/** The most Workers running at once, from a STUB_WORK_LOG of "start"/"end <ticket> <ms>" lines. */
function maxAtOnce(log: string): number {
  let now = 0;
  let max = 0;
  for (const line of log.split("\n")) {
    if (line.startsWith("start ")) max = Math.max(max, ++now);
    else if (line.startsWith("end ")) now--;
  }
  return max;
}

/** Asserts no Verifier run starts while another is still running; returns how many ran. */
function verifierRunsAlone(log: string): number {
  let holder: string | undefined;
  let runs = 0;
  for (const line of log.split("\n").filter((l) => l !== "")) {
    const [kind, ticket] = line.split(" ");
    if (kind === "start") {
      assert.equal(holder, undefined, `${ticket} started while ${holder} still ran the Verifier`);
      holder = ticket;
      runs++;
    } else {
      assert.equal(holder, ticket, `end of ${ticket} while ${holder} held the Verifier`);
      holder = undefined;
    }
  }
  return runs;
}

/** Point the Runner at a guild.config.json with these settings (GUILD_CONFIG). */
function withConfig(t: Run, config: Record<string, number>): void {
  const file = join(tempDir("guild-config-"), "guild.config.json");
  writeFileSync(file, JSON.stringify(config));
  t.env.GUILD_CONFIG = file;
}

/** Wait (up to 90 s on the clock, not a count of polls: each poll runs guild today and gets slower under load, and the full suite runs in shards side by side, ADR 0009) for `check` to pass. */
async function waitUntil(check: () => Promise<boolean>): Promise<void> {
  const end = Date.now() + 90_000;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.fail("timed out waiting for the Runner");
}

/** guild today's whole output. */
async function todayOutput(t: Run): Promise<string> {
  const r = await runGuild(["today"], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
  return r.stdout;
}

/**
 * Run `body` while H-02's Verifier run is held (the Runner waits for a release file); then let the
 * Verifier finish, whatever `body` did, and return the Runner's result.
 */
async function whileVerifierHeld(t: Run, body: () => Promise<void>): Promise<GuildResult> {
  commitVerifier(t, HOLDING_VERIFIER);
  /** Under /var/tmp: the Verifier only reads it, and its box has a fresh /tmp, which would hide a file there. */
  const releaseDir = mkdtempSync("/var/tmp/guild-release-");
  const release = join(releaseDir, "release");
  t.env.STUB_VERIFY_RELEASE = release;
  const running = startGuild(["run"], { env: t.env });
  try {
    await body();
  } finally {
    writeFileSync(release, "");
  }
  const result = await running.result;
  rmSync(releaseDir, { recursive: true, force: true });
  return result;
}

test("three queued Tickets with two Workers: at most two Workers at once, every Verifier run alone, and all three held", async () => {
  const t = setup();
  await queue(t, "H-02");
  await queue(t, "H-03");
  await queue(t, "H-04");
  workerChanges(t, passingChange, "H-02");
  workerChanges(t, { "src/three.ts": "export const three = 3;\n" }, "H-03");
  workerChanges(t, { "src/four.ts": "export const four = 4;\n" }, "H-04");
  commitVerifier(t, RECORDING_VERIFIER);
  const dir = tempDir("guild-parallel-");
  t.env.STUB_WORK_LOG = join(dir, "work.log");
  t.env.STUB_WORK_MS = "400";

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(maxAtOnce(readFileSync(t.env.STUB_WORK_LOG, "utf8")), 2, "two Workers ran at once, not more");
  assert.equal(verifierRunsAlone(verifierMarks(t)), 3, "three Verifier runs, never overlapping");
  for (const id of ["H-02", "H-03", "H-04"]) assert.match(r.stdout, new RegExp(`${id}: held`));
  assert.equal(outcomes(t).filter((o) => o.state === "held").length, 3);
});

test("concurrency 1 in the config runs the Tickets one by one", async () => {
  const t = setup();
  for (const id of ["H-02", "H-03", "H-04"]) await queue(t, id);
  workerChanges(t, passingChange, "H-02");
  workerChanges(t, { "src/three.ts": "export const three = 3;\n" }, "H-03");
  workerChanges(t, { "src/four.ts": "export const four = 4;\n" }, "H-04");
  withConfig(t, { workers: 1 });
  t.env.STUB_WORK_LOG = join(tempDir("guild-serial-"), "work.log");
  t.env.STUB_WORK_MS = "200";

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(maxAtOnce(readFileSync(t.env.STUB_WORK_LOG, "utf8")), 1);
  for (const id of ["H-02", "H-03", "H-04"]) assert.match(r.stdout, new RegExp(`${id}: held`));
});

test("a Verifier lock left by a killed Runner (its pid is dead) does not block the next run, and is removed at the end", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  mkdirSync(t.state, { recursive: true });
  const dead = runSync("true", []).pid;
  writeFileSync(join(t.state, "verifier-queue.json"), JSON.stringify({ pid: dead, ticket: "H-09", since: "2026-11-25T00:00:00.000Z" }));

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
  assert.equal(existsSync(join(t.state, "verifier-queue.json")), false);
});

test("guild today shows which Ticket holds the Verifier and which Tickets wait for it, during the run", async () => {
  const t = setup();
  await queue(t, "H-02");
  await queue(t, "H-03");
  workerChanges(t, passingChange, "H-02");
  workerChanges(t, { "src/three.ts": "export const three = 3;\n" }, "H-03");

  const r = await whileVerifierHeld(t, async () => {
    /** Which Ticket reaches the Verifier first depends on which Worker finishes first, so the holder is read from the output. */
    await waitUntil(async () => /^waiting: H-0[23]$/m.test(await todayOutput(t)));
    const during = await todayOutput(t);
    assert.match(during, /^Runner: running since \d\d:\d\d \(pid \d+\), in flight: H-02, H-03$/m);
    const holder = /^Verifier: (H-0[23]) since \d\d:\d\d$/m.exec(during)?.[1];
    assert.ok(holder, "one of the Tickets holds the Verifier");
    const waiter = holder === "H-02" ? "H-03" : "H-02";
    assert.match(during, new RegExp(`^waiting: ${waiter}$`, "m"));
  });
  assert.equal(r.code, 0, r.stderr);
  const after = await todayOutput(t);
  assert.match(after, /^Runner: not running$/m);
  assert.doesNotMatch(after, /^Verifier: /m);
});

test("a second guild run while one runs is refused with the reason, and the first still finishes", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);

  const r = await whileVerifierHeld(t, async () => {
    await waitUntil(async () => (await todayOutput(t)).includes("Verifier: H-02"));
    const second = await runGuild(["run"], { env: t.env });
    assert.equal(second.code, 1);
    assert.match(second.stderr, /guild run: a Runner is already running since \d\d:\d\d \(pid \d+\); wait for it or stop it/);
  });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
});

test("attempts 2 in the config: a Ticket whose Verifier fails every time is Blocked after two Attempts", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  withConfig(t, { attempts: 2 });
  t.fixture.setVerifierExits(1);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /attempt 2 of 2/);
  const [outcome] = outcomes(t);
  assert.equal(outcome.state, "blocked");
  assert.equal(outcome.attempts, 2);
  assert.match(String(outcome.reason), /^2 Attempts failed; last: Verifier: exit 1; Evidence: /);
});
