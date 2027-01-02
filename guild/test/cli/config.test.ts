import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, runGuild, tempDir } from "../harness.ts";

/** A settings file in a temp folder with `text` as its content. */
function configWith(text: string): Record<string, string> {
  const file = join(tempDir("guild-config-"), "guild.config.json");
  writeFileSync(file, text);
  return { GUILD_CONFIG: file };
}

test("no settings file means the defaults: 2 Workers, 3 Attempts, turns 40 and 80", async () => {
  const r = await runGuild(["config"], { env: { GUILD_CONFIG: join(tempDir("guild-config-"), "missing.json") } });
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))), {
    adapter: "claude-code",
    workers: 2,
    attempts: 3,
    turns: { warn: 40, stop: 80 },
    reviewer: { adapter: "claude-code" },
    cloud: { enabled: false, workers: 2, minutes: 30 },
    worker: { defaultModel: "gemini-helium-low" },
    coord: { rotateHours: 24 },
    review: { mode: "ci-first" },
    watch: { intervalSeconds: 60, maxCiFixes: 2 },
    slack: { pollSeconds: 10, digestTime: "09:00" },
  });
});

test("the Home's own guild.config.json holds the pilot's numbers", async () => {
  const r = await runGuild(["config"]);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))), {
    adapter: "claude-code",
    workers: 2,
    attempts: 3,
    turns: { warn: 40, stop: 80 },
    reviewer: { adapter: "claude-code", model: "gemini-4-hydrogen-medium", fastModel: "gemini-4-hydrogen-low" },
    cloud: { enabled: false, workers: 2, minutes: 30 },
    worker: { defaultModel: "gemini-helium-low" },
    coord: { rotateHours: 24 },
    review: { mode: "ci-first" },
    watch: { intervalSeconds: 60, maxCiFixes: 2 },
    slack: { pollSeconds: 10, digestTime: "09:00" },
  });
});

test("a key left out takes its default; the others are kept", async () => {
  const r = await runGuild(["config"], { env: configWith('{"workers": 1, "turns": {"stop": 60}}') });
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))), {
    adapter: "claude-code",
    workers: 1,
    attempts: 3,
    turns: { warn: 40, stop: 60 },
    reviewer: { adapter: "claude-code", model: "sonnet", fastModel: "haiku" },
    cloud: { enabled: false, workers: 2, minutes: 30 },
    worker: { defaultModel: "gemini-helium-low" },
    coord: { rotateHours: 24 },
    review: { mode: "ci-first" },
    watch: { intervalSeconds: 60, maxCiFixes: 2 },
    slack: { pollSeconds: 10, digestTime: "09:00" },
  });
});

test("Phase 1.1 config knobs accept valid custom values", async () => {
  const r = await runGuild(["config"], {
    env: configWith(
      JSON.stringify({
        cloud: { enabled: true },
        worker: { defaultModel: "gemini-4-hydrogen-low" },
        coord: { model: "gemini-4-hydrogen-medium", rotateHours: 12 },
        review: { mode: "local-first" },
      }),
    ),
  });
  assert.equal(r.code, 0, r.stderr);
  const parsed = JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))) as {
    cloud: unknown;
    worker: unknown;
    coord: unknown;
    review: unknown;
  };
  assert.deepEqual(parsed.cloud, { enabled: true, workers: 2, minutes: 30 });
  assert.deepEqual(parsed.worker, { defaultModel: "gemini-4-hydrogen-low" });
  assert.deepEqual(parsed.coord, { model: "gemini-4-hydrogen-medium", rotateHours: 12 });
  assert.deepEqual(parsed.review, { mode: "local-first" });
});

test("reviewer.fastModel defaults to reviewer.model when omitted, or keeps its configured value", async () => {
  const omitted = await runGuild(["config"], { env: configWith('{"reviewer": {"model": "gemini-9-test"}}') });
  assert.equal(omitted.code, 0, omitted.stderr);
  assert.deepEqual((JSON.parse(omitted.stdout.slice(omitted.stdout.indexOf("{"))) as { reviewer: unknown }).reviewer, {
    adapter: "claude-code",
    model: "gemini-9-test",
    fastModel: "gemini-9-test",
  });

  const explicit = await runGuild(["config"], { env: configWith('{"reviewer": {"model": "gemini-9-test", "fastModel": "gemini-9-fast"}}') });
  assert.equal(explicit.code, 0, explicit.stderr);
  assert.deepEqual((JSON.parse(explicit.stdout.slice(explicit.stdout.indexOf("{"))) as { reviewer: unknown }).reviewer, {
    adapter: "claude-code",
    model: "gemini-9-test",
    fastModel: "gemini-9-fast",
  });
});

test("a malformed settings file is refused with one line naming the problem", async () => {
  const cases: Array<[string, RegExp]> = [
    ["not json", /not valid JSON/],
    ["[1]", /must hold a JSON object/],
    ['{"workers": 0}', /workers must be a whole number/],
    ['{"attempts": 2.5}', /attempts must be a whole number/],
    ['{"workres": 2}', /unknown setting workres/],
    ['{"turns": {"warn": 80, "stop": 40}}', /turns.warn \(80\) must be below turns.stop \(40\)/],
    ['{"turns": {"soft": 1}}', /unknown setting turns.soft/],
    ['{"reviewer": {"model": ""}}', /reviewer.model must be a model name/],
    ['{"reviewer": {"model": 3}}', /reviewer.model must be a model name/],
    ['{"reviewer": {"fastModel": ""}}', /reviewer.fastModel must be a model name/],
    ['{"reviewer": {"fastModel": 3}}', /reviewer.fastModel must be a model name/],
    ['{"reviewer": {"name": "x"}}', /unknown setting reviewer.name/],
    ['{"reviewer": 1}', /reviewer must be an object/],
    ['{"cloud": {"enabled": "yes"}}', /cloud\.enabled must be true or false/],
    ['{"worker": {"defaultModel": ""}}', /worker\.defaultModel must be a model name/],
    ['{"worker": {"extra": 1}}', /unknown setting worker\.extra/],
    ['{"coord": {"model": ""}}', /coord\.model must be a model name/],
    ['{"coord": {"rotateHours": 0}}', /coord\.rotateHours must be a whole number/],
    ['{"coord": {"extra": 1}}', /unknown setting coord\.extra/],
    ['{"review": {"mode": "fast"}}', /review\.mode must be one of ci-first, local-first/],
    ['{"review": {"extra": 1}}', /unknown setting review\.extra/],
  ];
  for (const [text, reason] of cases) {
    const r = await runGuild(["config"], { env: configWith(text) });
    assert.equal(r.code, 1, `${text}: ${r.stdout}`);
    assert.equal(r.stderr.trimEnd().split("\n").length, 1, r.stderr);
    assert.match(r.stderr, reason, text);
  }
});
