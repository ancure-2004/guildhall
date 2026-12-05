import assert from "node:assert/strict";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, tempDir, test } from "../harness.ts";

test("roles resolve from HOME_ROOT with PACKAGE_ROOT fallback", async () => {
  const customHome = realpathSync(tempDir("guild-roles-home-"));
  writeFileSync(join(customHome, "guild.config.json"), JSON.stringify({ workers: 1 }));
  mkdirSync(join(customHome, "roles", "builder"), { recursive: true });
  writeFileSync(
    join(customHome, "roles", "builder", "builder.json"),
    JSON.stringify({ allow: ["custom-only/**"], deny: [] }),
  );

  const builderDenied = await runGuild(["hook", "pre-tool-use"], {
    cwd: customHome,
    env: {
      GUILD_HOME: customHome,
      GUILD_HARNESS: "claude-code",
      GUILD_ROLE: "builder",
      GUILD_PROJECT_DIR: customHome,
    },
    input: JSON.stringify({ tool_name: "Write", tool_input: { file_path: join(customHome, "src/index.ts") } }),
  });
  assert.equal(builderDenied.code, 0, builderDenied.stderr);
  assert.equal((JSON.parse(builderDenied.stdout) as { decision: string }).decision, "deny");

  const reviewerCheck = await runGuild(["hook", "pre-tool-use"], {
    cwd: customHome,
    env: {
      GUILD_HOME: customHome,
      GUILD_HARNESS: "claude-code",
      GUILD_ROLE: "reviewer",
      GUILD_PROJECT_DIR: customHome,
    },
    input: JSON.stringify({ tool_name: "Write", tool_input: { file_path: join(customHome, "src/index.ts") } }),
  });
  assert.equal(reviewerCheck.code, 0, reviewerCheck.stderr);
  assert.equal((JSON.parse(reviewerCheck.stdout) as { decision: string }).decision, "deny");
});

test("guild run starts alarm and resolves adapters from PACKAGE_ROOT when GUILD_HOME is a separate directory", async () => {
  const customHome = realpathSync(tempDir("guild-runner-home-"));
  writeFileSync(join(customHome, "guild.config.json"), JSON.stringify({ workers: 1 }));
  mkdirSync(join(customHome, "backlog"), { recursive: true });
  writeFileSync(join(customHome, "backlog", "tickets.jsonl"), "");

  const r = await runGuild(["run"], {
    cwd: customHome,
    env: { GUILD_HOME: customHome },
  });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Nothing queued\./);
});
