/**
 * Regression test: Runner passes GUILD_HOME=HOME_ROOT to Workers and Reviewers
 * so they still load playbooks cleanly when ~/.config/guildhall/home is stale.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir, test } from "../harness.ts";
import { queue, runner, setup } from "../runner-setup.ts";

test("Worker loads playbooks cleanly when ~/.config/guildhall/home points to a nonexistent directory", async () => {
  const t = setup();
  const fakeHome = tempDir("guild-stale-home-");
  mkdirSync(join(fakeHome, ".config/guildhall"), { recursive: true });
  writeFileSync(join(fakeHome, ".config/guildhall/home"), "/nonexistent/stale/home\n");
  t.env.HOME = fakeHome;
  delete t.env.GUILD_HOME;

  await queue(t);
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: (ready|held - Reviewed)/);
});
