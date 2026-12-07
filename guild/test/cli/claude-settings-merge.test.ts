import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createFixtureProject, runGuild, runSync, test } from "../harness.ts";

test("guild adapter home-hooks claude-code preserves existing settings and user hooks", async () => {
  const project = createFixtureProject({ files: { "README.md": "hello\n" } });
  const claudeDir = join(project.dir, ".claude");
  mkdirSync(claudeDir, { recursive: true });
  const settingsPath = join(claudeDir, "settings.local.json");
  const initial = {
    permissions: { allow: ["Bash(ls:*)"] },
    env: { FOO: "bar" },
    enabledMcpjsonServers: ["my-mcp"],
    hooks: {
      PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo user-pre" }] }],
      UserCustomEvent: [{ matcher: ".*", hooks: [{ type: "command", command: "echo custom" }] }],
    },
  };
  writeFileSync(settingsPath, JSON.stringify(initial, null, 2) + "\n");

  const r = await runGuild(["adapter", "home-hooks", "claude-code", project.dir], { cwd: project.dir });
  assert.equal(r.code, 0, r.stderr);

  const updated = JSON.parse(readFileSync(settingsPath, "utf8")) as Record<string, unknown>;
  assert.deepEqual(updated.permissions, initial.permissions);
  assert.deepEqual(updated.env, initial.env);
  assert.deepEqual(updated.enabledMcpjsonServers, initial.enabledMcpjsonServers);

  const hooks = updated.hooks as Record<string, Array<{ matcher?: string; hooks?: Array<{ command?: string }> }>>;
  assert.deepEqual(hooks.UserCustomEvent, initial.hooks.UserCustomEvent);
  assert.ok(
    hooks.PreToolUse.some((entry) => entry.hooks?.some((h) => h.command === "echo user-pre")),
    "user PreToolUse hook should be preserved",
  );
  assert.ok(
    hooks.PreToolUse.some((entry) => entry.hooks?.some((h) => h.command === "guild home-rail --harness claude-code")),
    "Guildhall home-rail hook should be added",
  );

  const w = await runGuild(["adapter", "worker-hooks", "claude-code", project.dir], { cwd: project.dir });
  assert.equal(w.code, 0, w.stderr);
  const afterWorker = JSON.parse(readFileSync(settingsPath, "utf8")) as Record<string, unknown>;
  assert.deepEqual(afterWorker.permissions, initial.permissions);
  assert.deepEqual(afterWorker.env, initial.env);
  const workerHooks = afterWorker.hooks as Record<string, Array<{ matcher?: string; hooks?: Array<{ command?: string }> }>>;
  assert.deepEqual(workerHooks.UserCustomEvent, initial.hooks.UserCustomEvent);
  assert.ok(
    workerHooks.PreToolUse.some((entry) => entry.hooks?.some((h) => h.command === "echo user-pre")),
    "user PreToolUse hook should be preserved after worker-hooks",
  );
  assert.ok(
    workerHooks.PreToolUse.some((entry) => entry.hooks?.some((h) => h.command === "guild hook pre-tool-use --harness claude-code")),
    "Guildhall worker pre-tool-use hook should be added",
  );
});

test("guild adapter worker-hooks claude-code fails safely on invalid JSON without overwriting", async () => {
  const project = createFixtureProject({ files: { "README.md": "hello\n" } });
  const claudeDir = join(project.dir, ".claude");
  mkdirSync(claudeDir, { recursive: true });
  const settingsPath = join(claudeDir, "settings.local.json");
  writeFileSync(settingsPath, "{ broken");

  const r = await runGuild(["adapter", "worker-hooks", "claude-code", project.dir], { cwd: project.dir });
  assert.notEqual(r.code, 0, "should exit non-zero on invalid JSON");
  assert.equal(readFileSync(settingsPath, "utf8"), "{ broken");
});

test("guild adapter worker-hooks normalizes CRLF in info/exclude and hides untracked files in mixed tracked/untracked dirs", async () => {
  const project = createFixtureProject({
    files: {
      ".claude/tracked.txt": "tracked\n",
    },
  });
  writeFileSync(join(project.dir, ".claude/untracked.txt"), "untracked\n");

  const excludePath = join(project.dir, ".git", "info", "exclude");
  writeFileSync(excludePath, "# comment\r\n/.claude\r\n");

  const r = await runGuild(["adapter", "worker-hooks", "claude-code", project.dir], { cwd: project.dir });
  assert.equal(r.code, 0, r.stderr);

  const excludeAfter = readFileSync(excludePath, "utf8");
  const lines = excludeAfter.split(/\r?\n/).filter((l) => l === "/.claude");
  assert.equal(lines.length, 1, "should not duplicate /.claude when CRLF is present");

  const status = runSync("git", ["status", "--porcelain"], { cwd: project.dir, encoding: "utf8" });
  assert.equal(status.stdout.trim(), "", "untracked.txt inside .claude/ should be hidden from git status");
});
