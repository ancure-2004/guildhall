import assert from "node:assert/strict";
import { test, createFixtureProject, runGuild } from "../harness.ts";

const project = createFixtureProject({ files: { "src/app.ts": "export {};\n" } });

test("guild hook pre-tool-use defaults to --harness agy and behaves identically", async () => {
  const payload = JSON.stringify({
    conversationId: "conv-1",
    hookEventName: "PreToolUse",
    workspacePaths: [project.dir],
    cwd: project.dir,
    stepIdx: 1,
    toolCall: { id: "call-1", name: "view_file", args: { AbsolutePath: `${project.dir}/src/app.ts` } },
  });
  const env = { GUILD_ROLE: "builder", GUILD_TICKET: "T-1", GUILD_PROJECT_DIR: project.dir };

  const implicit = await runGuild(["hook", "pre-tool-use"], { cwd: project.dir, input: payload, env });
  const explicit = await runGuild(["hook", "pre-tool-use", "--harness", "agy"], { cwd: project.dir, input: payload, env });

  assert.equal(implicit.code, 0, implicit.stderr);
  assert.equal(explicit.code, 0, explicit.stderr);
  assert.equal(implicit.stdout.trim(), explicit.stdout.trim());
});

test("guild hook rejects unknown --harness values non-zero", async () => {
  const r = await runGuild(["hook", "pre-tool-use", "--harness", "unknown"], {
    cwd: project.dir,
    input: "{}",
    env: { GUILD_ROLE: "builder", GUILD_TICKET: "T-1", GUILD_PROJECT_DIR: project.dir },
  });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /unknown/);
});
