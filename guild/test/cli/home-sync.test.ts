import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, tempDir, test } from "../harness.ts";

test("guild sync --dry-run writes nothing, default sync restores missing and preserves edited, --force overwrites", async () => {
  const fakeHome = realpathSync(tempDir("guild-sync-user-"));
  const target = realpathSync(tempDir("guild-sync-home-"));

  const init = await runGuild(["init", target, "--yes", "--adapter", "none", "--no-git"], {
    cwd: fakeHome,
    env: { HOME: fakeHome },
  });
  assert.equal(init.code, 0, init.stderr);

  const reviewerMd = join(target, "roles", "reviewer", "reviewer.md");
  rmSync(reviewerMd);
  assert.ok(!existsSync(reviewerMd));

  const builderMd = join(target, "roles", "builder", "builder.md");
  writeFileSync(builderMd, "# Custom Builder\nKeep my edits.\n", "utf8");

  const dry = await runGuild(["sync", "roles", "--dry-run"], {
    cwd: target,
    env: { GUILD_HOME: target, HOME: fakeHome },
  });
  assert.equal(dry.code, 0, dry.stderr);
  assert.ok(!existsSync(reviewerMd), "dry-run must not restore deleted file");
  assert.equal(readFileSync(builderMd, "utf8"), "# Custom Builder\nKeep my edits.\n");

  const synced = await runGuild(["sync", "roles"], {
    cwd: target,
    env: { GUILD_HOME: target, HOME: fakeHome },
  });
  assert.equal(synced.code, 0, synced.stderr);
  assert.ok(existsSync(reviewerMd), "default sync must restore deleted role");
  assert.equal(readFileSync(builderMd, "utf8"), "# Custom Builder\nKeep my edits.\n");

  const forced = await runGuild(["sync", "roles", "--force"], {
    cwd: target,
    env: { GUILD_HOME: target, HOME: fakeHome },
  });
  assert.equal(forced.code, 0, forced.stderr);
  assert.notEqual(readFileSync(builderMd, "utf8"), "# Custom Builder\nKeep my edits.\n");
});

test("guild sync bogus exits 1 with valid category names", async () => {
  const target = realpathSync(tempDir("guild-sync-bogus-"));
  writeFileSync(join(target, "guild.config.json"), JSON.stringify({ workers: 1 }));

  const r = await runGuild(["sync", "bogus"], {
    cwd: target,
    env: { GUILD_HOME: target },
  });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /roles|playbooks|skills|standards|all/);
});
