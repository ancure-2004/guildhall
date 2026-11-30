/**
 * Two Tickets of one Project starting together (day 6, found on the first real Home run): both fetched the Master's copy's
 * `origin` at once and git refused one ("incorrect old value"), Blocking a Ticket that had done nothing wrong. A Ticket's copy
 * is now prepared one at a time per Project. The origin's fetch is slowed by a second so the two always overlap.
 */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { commitOnOrigin, queue, setup, withOrigin } from "../runner-setup.ts";
import { runBounded } from "../runner-box-helpers.ts";
import { tempDir, test } from "../harness.ts";

test("two Tickets of one Project starting together both get their copy: neither Blocks on the origin fetch", async () => {
  const t = setup();
  const config = join(tempDir("guild-race-config-"), "guild.config.json");
  writeFileSync(config, JSON.stringify({ workers: 2, attempts: 1 }));
  t.env.GUILD_CONFIG = config;
  const bare = withOrigin(t);
  commitOnOrigin(t, bare, { "src/merged.ts": "export const merged = 1;\n" });
  t.fixture.git("config", "remote.origin.uploadpack", "sleep 1; git-upload-pack");
  await queue(t, "H-02");
  await queue(t, "H-03");
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended");
  assert.doesNotMatch(r.stdout, /could not fetch origin/, r.stdout);
  assert.match(r.stdout, /H-02: copy /);
  assert.match(r.stdout, /H-03: copy /);
});
