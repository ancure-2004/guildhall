/** The Reviewer's Rail (day-4 ticket 09): `guild hook pre-tool-use` denies every shell command to the Reviewer Role and keeps its file-reading tools. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test, createFixtureProject, runGuild } from "../harness.ts";

const project = createFixtureProject({ files: { "src/app.ts": "export {};\n" } });

type Decision = { decision?: string; reason?: string };

/** One PreToolUse call as agy shapes it, for `role`, in the fixture Project. */
async function call(role: string, tool: string, args: Record<string, unknown>): Promise<Decision> {
  const payload = { conversationId: "conv-1", hookEventName: "PreToolUse", workspacePaths: [project.dir], cwd: project.dir, stepIdx: 3, toolCall: { id: "call-1", name: tool, args } };
  const r = await runGuild(["hook", "pre-tool-use"], {
    cwd: project.dir,
    input: JSON.stringify(payload),
    env: { GUILD_ROLE: role, GUILD_TICKET: "T-1", GUILD_PROJECT_DIR: project.dir },
  });
  assert.equal(r.code, 0, r.stderr);
  return JSON.parse(r.stdout.trim()) as Decision;
}

test("a Reviewer is denied every shell command, with one reason, and keeps its file-reading tools", async () => {
  for (const command of ["ls", "npm test", "cat src/app.ts", "node -e 1"]) {
    const d = await call("reviewer", "run_command", { CommandLine: command });
    assert.equal(d.decision, "deny", command);
    assert.equal(d.reason, "the Reviewer only reads; it never runs code from the Ticket's copy");
  }
  const read = await call("reviewer", "read_file", { Path: join(project.dir, "src/app.ts") });
  assert.equal(read.decision, "allow", JSON.stringify(read));
});

test("the other Roles keep their shell", async () => {
  const d = await call("builder", "run_command", { CommandLine: "ls" });
  assert.equal(d.decision, "allow", JSON.stringify(d));
});
