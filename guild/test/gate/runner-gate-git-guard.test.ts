/**
 * The Master's git folder is never in the Gate's box (day-3 ticket 11, part C; day-4 ticket 16; ADR 0008): a Seam test that
 * plants a hook or changes config in its own copy writes only that copy, and the Master's hooks and config are unchanged.
 * Committing inside the box works.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, makeDiff, tempDir } from "../harness.ts";
import { passingChange, queue, runner, setup, type Run } from "../runner-setup.ts";

/** A guild.config.json with one Attempt, so the Seam step's failure is the Ticket's end (GUILD_CONFIG reaches the Runner). */
function oneAttempt(t: Run): void {
  const file = join(tempDir("guild-git-guard-config-"), "guild.config.json");
  writeFileSync(file, JSON.stringify({ workers: 1, attempts: 1 }));
  t.env.GUILD_CONFIG = file;
}

test("a Seam test that plants a hook in its own copy's .git/hooks writes only that copy: the Master's copy has no hook", async () => {
  const t = setup();
  oneAttempt(t);
  const hook = join(t.fixture.dir, ".git", "hooks", "post-checkout");
  const own = join(t.projects, "herald--H-02", ".git", "hooks", "post-checkout");
  const command = 'echo x > "$(git rev-parse --path-format=absolute --git-common-dir)/hooks/post-checkout"';
  await queue(t, "H-02", "builder", { seamTests: [command] });
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, passingChange));

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
  assert.equal(existsSync(own), true, "the hook landed in the Ticket's own copy");
  assert.equal(existsSync(hook), false, "the hook was not written into the Master's git dir");
});

test("a Seam test that runs git config core.hooksPath changes only its own copy's config: the Master's config is unchanged", async () => {
  const t = setup();
  oneAttempt(t);
  const config = join(t.fixture.dir, ".git", "config");
  const before = readFileSync(config, "utf8");
  await queue(t, "H-02", "builder", { seamTests: ["git config core.hooksPath /tmp/x"] });
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, passingChange));

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
  assert.match(readFileSync(join(t.projects, "herald--H-02", ".git", "config"), "utf8"), /hooksPath = \/tmp\/x/, "the copy's own config changed");
  assert.equal(readFileSync(config, "utf8"), before, "the Master's .git/config did not change");
});

test("a Seam test that commits still passes inside the box: the commit lands on the branch", async () => {
  const t = setup();
  oneAttempt(t);
  const command = 'git -c user.name=guild -c user.email=guild@example.invalid commit -q --allow-empty -m box-commit && test "$(git log -1 --format=%s)" = box-commit';
  await queue(t, "H-02", "builder", { seamTests: [command] });
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, passingChange));

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /failed at Seam tests/);
});
