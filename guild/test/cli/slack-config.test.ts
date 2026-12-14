import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, runGuild, tempDir } from "../harness.ts";

/** A settings file in a temp folder with `text` as its content. */
function configWith(text: string): Record<string, string> {
  const file = join(tempDir("guild-slack-config-"), "guild.config.json");
  writeFileSync(file, text);
  return { GUILD_CONFIG: file };
}

test("missing slack key prints defaults including pollSeconds: 10 and digestTime: 09:00", async () => {
  const r = await runGuild(["config"], { env: { GUILD_CONFIG: join(tempDir("guild-slack-config-"), "missing.json") } });
  assert.equal(r.code, 0, r.stderr);
  const parsed = JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))) as { slack: unknown };
  assert.deepEqual(parsed.slack, { pollSeconds: 10, digestTime: "09:00" });
});

test("valid slack settings are accepted and preserved", async () => {
  const r = await runGuild(["config"], { env: configWith('{"slack": {"pollSeconds": 5, "digestTime": "off"}}') });
  assert.equal(r.code, 0, r.stderr);
  const parsed = JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))) as { slack: unknown };
  assert.deepEqual(parsed.slack, { pollSeconds: 5, digestTime: "off" });

  const midnight = await runGuild(["config"], { env: configWith('{"slack": {"digestTime": "00:00"}}') });
  assert.equal(midnight.code, 0, midnight.stderr);
  const parsedMidnight = JSON.parse(midnight.stdout.slice(midnight.stdout.indexOf("{"))) as { slack: unknown };
  assert.deepEqual(parsedMidnight.slack, { pollSeconds: 10, digestTime: "00:00" });

  const endOfDay = await runGuild(["config"], { env: configWith('{"slack": {"digestTime": "23:59"}}') });
  assert.equal(endOfDay.code, 0, endOfDay.stderr);
  const parsedEndOfDay = JSON.parse(endOfDay.stdout.slice(endOfDay.stdout.indexOf("{"))) as { slack: unknown };
  assert.deepEqual(parsedEndOfDay.slack, { pollSeconds: 10, digestTime: "23:59" });
});

test("invalid slack settings are refused with one line naming the bad setting", async () => {
  const cases: Array<[string, RegExp]> = [
    ['{"slack": 1}', /slack must be an object/],
    ['{"slack": {"extra": 1}}', /unknown setting slack\.extra/],
    ['{"slack": {"pollSeconds": 0}}', /slack\.pollSeconds must be a whole number of at least 1/],
    ['{"slack": {"pollSeconds": -1}}', /slack\.pollSeconds must be a whole number of at least 1/],
    ['{"slack": {"pollSeconds": 1.5}}', /slack\.pollSeconds must be a whole number of at least 1/],
    ['{"slack": {"pollSeconds": "10"}}', /slack\.pollSeconds must be a whole number of at least 1/],
    ['{"slack": {"digestTime": "25:99"}}', /slack\.digestTime/],
    ['{"slack": {"digestTime": "25:00"}}', /slack\.digestTime/],
    ['{"slack": {"digestTime": "9:00"}}', /slack\.digestTime/],
    ['{"slack": {"digestTime": "invalid"}}', /slack\.digestTime/],
    ['{"slack": {"digestTime": 900}}', /slack\.digestTime/],
  ];
  for (const [text, reason] of cases) {
    const r = await runGuild(["config"], { env: configWith(text) });
    assert.equal(r.code, 1, `${text}: ${r.stdout}`);
    assert.equal(r.stderr.trimEnd().split("\n").length, 1, r.stderr);
    assert.match(r.stderr, reason, text);
  }
});
