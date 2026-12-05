import assert from "node:assert/strict";
import { test, createFixtureProject, runGuild } from "../harness.ts";

const project = createFixtureProject({ files: { "src/app.ts": "export {};\n" } });

test("guild hook pre-tool-use --harness opencode decodes plugin payload and denies restricted paths", async () => {
  const deniedPayload = JSON.stringify({
    sessionID: "sess-oc-1",
    tool: "edit",
    args: { filePath: "/etc/passwd" },
  });
  const env = { GUILD_ROLE: "builder", GUILD_TICKET: "T-1", GUILD_PROJECT_DIR: project.dir };

  const denied = await runGuild(["hook", "pre-tool-use", "--harness", "opencode"], {
    cwd: project.dir,
    input: deniedPayload,
    env,
  });
  assert.equal(denied.code, 0, denied.stderr);
  const out = JSON.parse(denied.stdout.trim()) as { decision?: string; reason?: string };
  assert.equal(out.decision, "deny");
  assert.ok(out.reason);

  const allowedPayload = JSON.stringify({
    sessionID: "sess-oc-1",
    tool: "read",
    args: { filePath: `${project.dir}/src/app.ts` },
  });
  const allowed = await runGuild(["hook", "pre-tool-use", "--harness", "opencode"], {
    cwd: project.dir,
    input: allowedPayload,
    env,
  });
  assert.equal(allowed.code, 0, allowed.stderr);
  const allowedOut = JSON.parse(allowed.stdout.trim()) as { decision?: string };
  assert.notEqual(allowedOut.decision, "deny");
});
