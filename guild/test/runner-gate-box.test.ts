/**
 * The Gate's Project-code steps inside bwrap (day-3 ticket 11, part B; ADR 0008): the Seam tests, red-on-base and
 * ./verify run with the real bwrap. The temp HOME for the escape test lives under /var/tmp, not /tmp: /tmp is a
 * fresh tmpfs inside the box, where a write would succeed and prove nothing.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeDiff, tempDir } from "./harness.ts";
import { passingChange, queue, runner, setup, type Run } from "./runner-setup.ts";

/** A guild.config.json with one Worker and the given Attempts (GUILD_CONFIG reaches the Runner). */
function attempts(t: Run, n: number): void {
  const file = join(tempDir("guild-box-config-"), "guild.config.json");
  writeFileSync(file, JSON.stringify({ workers: 1, attempts: n }));
  t.env.GUILD_CONFIG = file;
}

test("a Seam test that writes into $HOME fails its step with Read-only file system, and the HOME gets no file", async () => {
  const t = setup();
  const home = mkdtempSync("/var/tmp/guild-box-home-");
  try {
    t.env.HOME = home;
    attempts(t, 2);
    const envDir = tempDir("guild-envs-");
    t.env.STUB_ENV_DIR = envDir;
    await queue(t, "H-02", "builder", { seamTests: ['touch "$HOME/escaped"'] });
    writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, passingChange));

    const r = await runner(t);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /H-02: attempt 1 failed at Seam tests: touch "\$HOME\/escaped": exit 1/);
    const report = readFileSync(join(envDir, "H-02.attempt-2.report.md"), "utf8");
    assert.match(report, /Read-only file system/);
    assert.equal(existsSync(join(home, "escaped")), false, "the write never reached HOME");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("a fake ./verify that writes into the Evidence folder still works inside the box: the Ticket is held", async () => {
  const t = setup();
  attempts(t, 1);
  await queue(t, "H-02", "builder", { seamTests: ["test -f src/new.ts"] });
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, passingChange));

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held - /);
  const evidence = join(t.evidence, "H-02", "attempt-1");
  assert.ok(existsSync(join(evidence, "env.txt")), "the Verifier wrote into the Evidence folder");
  assert.match(readFileSync(join(evidence, "verify.log"), "utf8"), /Verifier run 1/);
});

test("without bwrap the Gate's Project-code steps Block the Ticket with bwrap is not installed", async () => {
  const t = setup();
  attempts(t, 1);
  t.env.GUILD_BWRAP = join(t.state, "no-such-bwrap");
  await queue(t, "H-02", "builder", { seamTests: ["true"] });
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, passingChange));

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - bwrap is not installed/);
});
