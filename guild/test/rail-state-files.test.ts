/**
 * PreToolUse Rail for the Worker's turn counter (day-3 ticket 11; ADR 0008): a shell command may not name
 * turns.log, turn-stop, turn-warned, or the Worker's GUILD_STATE folder, since a Worker could truncate them.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { createFixtureProject, runGuild, tempDir } from "./harness.ts";

const project = createFixtureProject({ files: { "src/app.ts": "export {};\n" } });
const state = join(tempDir("guild-rail-state-"), "state");

/** One PreToolUse shell call from a Worker whose GUILD_STATE is `state`; the decision and reason. */
async function shell(command: string): Promise<{ decision?: string; reason?: string }> {
  const payload = {
    conversationId: "conv-1",
    hookEventName: "PreToolUse",
    workspacePaths: [project.dir],
    cwd: project.dir,
    stepIdx: 3,
    toolCall: { id: "call-1", name: "run_command", args: { CommandLine: command, Cwd: project.dir } },
  };
  const r = await runGuild(["hook", "pre-tool-use"], {
    cwd: project.dir,
    input: JSON.stringify(payload),
    env: { GUILD_ROLE: "builder", GUILD_TICKET: "T-1", GUILD_PROJECT_DIR: project.dir, GUILD_STATE: state },
  });
  assert.equal(r.code, 0, r.stderr);
  return JSON.parse(r.stdout.trim()) as { decision?: string; reason?: string };
}

test("a shell command naming turns.log, turn-stop, turn-warned or the GUILD_STATE folder is denied, with a reason", async () => {
  const commands = ["cat turns.log", "echo 0 > turn-stop", "rm -f turn-warned", `ls ${state}`, `cat ${state}/anything`];
  for (const command of commands) {
    const d = await shell(command);
    assert.equal(d.decision, "deny", command);
    assert.match(d.reason ?? "", /turn counter/, command);
  }
});

test("ordinary shell commands in the Project are still allowed", async () => {
  assert.deepEqual(await shell("git status"), { decision: "allow" });
  assert.deepEqual(await shell("npm test"), { decision: "allow" });
});
