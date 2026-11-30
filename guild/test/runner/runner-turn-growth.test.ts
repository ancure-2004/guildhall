import { test, runGuild, tempDir, makeDiff } from "../harness.ts";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { outcomes, queue, runner, setup, type Run } from "../runner-setup.ts";

/** A guild.config.json with the given text, reaching the Runner and the Worker's hooks. */
function config(env: Record<string, string>, text: string): void {
  const file = join(tempDir("guild-turn-config-"), "guild.config.json");
  writeFileSync(file, text);
  env.GUILD_CONFIG = file;
}

/** Attempt n's own diff, so each Attempt adds a file of its own (progress). */
function progress(t: Run, ...attempts: number[]): void {
  for (const n of attempts) writeFileSync(join(t.diffs, `H-02.attempt-${n}.diff`), makeDiff(t.fixture, { [`src/attempt-${n}.ts`]: `export const a${n} = ${n};\n` }));
}

/** The stop count the hooks were given for each Attempt, from the env the stub Adapter recorded. */
function stopsSeen(dir: string, attempts: number): string[] {
  return Array.from({ length: attempts }, (_, i) => String((JSON.parse(readFileSync(join(dir, `H-02.attempt-${i + 1}.json`), "utf8")) as Record<string, string>).GUILD_TURN_STOP));
}

test("the budget moves to the next entry after a hard stop with progress; the commit Attempt in between does not move it", async () => {
  const t = setup();
  await queue(t);
  config(t.env, JSON.stringify({ turns: { warn: 3, stop: [5, 6, 7] } }));
  t.env.STUB_TOOL_CALLS = "9";
  t.env.STUB_ENV_DIR = tempDir("guild-stub-env-");
  progress(t, 1, 2, 3);
  t.fixture.setVerifierExits(1);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(stopsSeen(t.env.STUB_ENV_DIR, 3), ["5", "15", "6"], "Attempt 2 is the commit Attempt (15 turns); the budget moved to 6 after Attempt 1");
  assert.match(r.stdout, /H-02: blocked - too big, split it: the Worker hit the 6-turn hard stop/);
});

test("a hard stop with no change to the files keeps the same entry", async () => {
  const t = setup();
  await queue(t);
  config(t.env, JSON.stringify({ turns: { warn: 3, stop: [5, 6, 7] } }));
  t.env.STUB_TOOL_CALLS = "9";
  t.env.STUB_ENV_DIR = tempDir("guild-stub-env-");

  t.fixture.setVerifierExits(1);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(stopsSeen(t.env.STUB_ENV_DIR, 3), ["5", "15", "5"]);
});

test("a Gate failure without a hard stop keeps the same entry, however much the Worker changed", async () => {
  const t = setup();
  await queue(t);
  config(t.env, JSON.stringify({ turns: { warn: 3, stop: [5, 6, 7] } }));
  t.env.STUB_TOOL_CALLS = "2";
  t.env.STUB_ENV_DIR = tempDir("guild-stub-env-");
  progress(t, 1, 2, 3);
  t.fixture.setVerifierExits(1, 1, 0);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(stopsSeen(t.env.STUB_ENV_DIR, 3), ["5", "5", "5"]);
  assert.equal(outcomes(t)[0].state, "held");
});

test("a single number still works: the same stop for every Attempt", async () => {
  const t = setup();
  await queue(t);
  config(t.env, JSON.stringify({ turns: { warn: 3, stop: 5 } }));
  t.env.STUB_TOOL_CALLS = "7";
  t.env.STUB_ENV_DIR = tempDir("guild-stub-env-");
  progress(t, 1, 2, 3);
  t.fixture.setVerifierExits(1);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(stopsSeen(t.env.STUB_ENV_DIR, 3), ["5", "15", "5"]);
});

test("guild config shows a list, and refuses a malformed one in one line", async () => {
  const shown = setup();
  config(shown.env, '{"turns": {"warn": 20, "stop": [80, 100, 120]}}');
  const ok = await runGuild(["config"], { env: shown.env });
  assert.equal(ok.code, 0, ok.stderr);
  assert.deepEqual((JSON.parse(ok.stdout.slice(ok.stdout.indexOf("{"))) as { turns: unknown }).turns, { warn: 20, stop: [80, 100, 120] });

  const list = /turns.stop must be a whole number or a list of whole numbers, each at least 1/;
  const bad: Array<[string, RegExp]> = [
    ['{"turns": {"stop": []}}', list],
    ['{"turns": {"stop": [80, "x"]}}', list],
    ['{"turns": {"stop": [80, 0]}}', list],
    ['{"turns": {"warn": 90, "stop": [100, 80]}}', /turns.warn \(90\) must be below turns.stop \(80\)/],
  ];
  for (const [text, message] of bad) {
    const t = setup();
    config(t.env, text);
    const r = await runGuild(["config"], { env: t.env });
    assert.equal(r.code, 1, text);
    assert.match(r.stderr, message, text);
    assert.equal(r.stderr.trim().split("\n").length, 1, `one line: ${r.stderr}`);
  }
});
