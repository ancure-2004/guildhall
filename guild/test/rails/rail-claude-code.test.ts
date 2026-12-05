import assert from "node:assert/strict";
import { test, createFixtureProject, runGuild } from "../harness.ts";

const project = createFixtureProject({ files: { "src/app.ts": "export {};\n" } });

test("guild hook pre-tool-use --harness claude-code decodes tool_name/tool_input and encodes hookSpecificOutput.permissionDecision", async () => {
  const deniedPayload = JSON.stringify({
    session_id: "sess-1",
    hook_event_name: "PreToolUse",
    tool_name: "Edit",
    tool_input: { file_path: "/etc/passwd" },
  });
  const env = { GUILD_ROLE: "builder", GUILD_TICKET: "T-1", GUILD_PROJECT_DIR: project.dir };

  const denied = await runGuild(["hook", "pre-tool-use", "--harness", "claude-code"], {
    cwd: project.dir,
    input: deniedPayload,
    env,
  });
  assert.equal(denied.code, 0, denied.stderr);
  const out = JSON.parse(denied.stdout.trim()) as {
    hookSpecificOutput?: { hookEventName?: string; permissionDecision?: string; permissionDecisionReason?: string };
  };
  assert.equal(out.hookSpecificOutput?.hookEventName, "PreToolUse");
  assert.equal(out.hookSpecificOutput?.permissionDecision, "deny");
  assert.ok(out.hookSpecificOutput?.permissionDecisionReason);

  const allowedPayload = JSON.stringify({
    session_id: "sess-1",
    hook_event_name: "PreToolUse",
    tool_name: "Read",
    tool_input: { file_path: `${project.dir}/src/app.ts` },
  });
  const allowed = await runGuild(["hook", "pre-tool-use", "--harness", "claude-code"], {
    cwd: project.dir,
    input: allowedPayload,
    env,
  });
  assert.equal(allowed.code, 0, allowed.stderr);
  const allowedOut = JSON.parse(allowed.stdout.trim()) as {
    hookSpecificOutput?: { permissionDecision?: string };
  };
  assert.equal(allowedOut.hookSpecificOutput?.permissionDecision, "allow");
});

test("guild hook pre-tool-use --harness claude-code without GUILD_TICKET denies via hookSpecificOutput", async () => {
  const r = await runGuild(["hook", "pre-tool-use", "--harness", "claude-code"], {
    cwd: project.dir,
    input: JSON.stringify({ tool_name: "Read", tool_input: { file_path: `${project.dir}/src/app.ts` } }),
    env: { GUILD_ROLE: "builder", GUILD_PROJECT_DIR: project.dir },
  });
  assert.equal(r.code, 0, r.stderr);
  const out = JSON.parse(r.stdout.trim()) as { hookSpecificOutput?: { permissionDecision?: string } };
  assert.equal(out.hookSpecificOutput?.permissionDecision, "deny");
});
