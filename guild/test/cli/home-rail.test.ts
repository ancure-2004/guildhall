/**
 * The Chief's Backlog Rail (ticket 07): `guild home-rail claude-code` reads one
 * Claude Code PreToolUse call and denies only what reaches the Home's Backlog.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test, HOME_ROOT, runGuild } from "../harness.ts";

/** Run the Rail on one Claude Code PreToolUse payload. */
function claude(tool: string, input: Record<string, unknown>, cwd = HOME_ROOT) {
  const payload = { hook_event_name: "PreToolUse", cwd, tool_name: tool, tool_input: input };
  return runGuild(["home-rail", "claude-code"], { input: JSON.stringify(payload) });
}

/** The deny reason in Claude Code's PreToolUse answer, or undefined when guild has no opinion. */
function denied(stdout: string): string | undefined {
  if (stdout.trim() === "") return undefined;
  const out = JSON.parse(stdout) as { hookSpecificOutput?: { hookEventName?: string; permissionDecision?: string; permissionDecisionReason?: string } };
  assert.equal(out.hookSpecificOutput?.hookEventName, "PreToolUse");
  assert.equal(out.hookSpecificOutput?.permissionDecision, "deny");
  return out.hookSpecificOutput?.permissionDecisionReason;
}

test("a file write under the Home's backlog/ is denied, naming guild", async () => {
  const cases: Array<[string, Record<string, unknown>]> = [
    ["Edit", { file_path: join(HOME_ROOT, "backlog/backlog.md"), old_string: "a", new_string: "b" }],
    ["Write", { file_path: "backlog/new.md", content: "x" }],
    ["MultiEdit", { file_path: join(HOME_ROOT, "backlog", "backlog.md"), edits: [] }],
    ["NotebookEdit", { notebook_path: join(HOME_ROOT, "backlog/n.ipynb"), new_source: "" }],
  ];
  for (const [tool, input] of cases) {
    const r = await claude(tool, input);
    assert.equal(r.code, 0, r.stderr);
    assert.match(denied(r.stdout) ?? "", /guild request add/, `${tool} ${JSON.stringify(input)}`);
  }
});

test("a write anywhere else gets no opinion, so normal permissions apply", async () => {
  for (const file of [join(HOME_ROOT, "guild/src/cli.ts"), "docs/tickets/x.md", join(HOME_ROOT, "docs/backlog-notes.md"), "/tmp/backlog/x"]) {
    const r = await claude("Write", { file_path: file, content: "x" });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stdout, "", file);
  }
});

test("a shell command naming backlog/, backlog.md or tasks-axi is denied; the word alone and guild are fine", async () => {
  for (const command of ["cat backlog/backlog.md", "sed -i s/a/b/ ./backlog/backlog.md", "echo x >> backlog.md", "tasks-axi list --file x", "cd /tmp && tasks-axi add y"]) {
    const r = await claude("Bash", { command });
    assert.match(denied(r.stdout) ?? "", /guild today/, command);
  }
  for (const command of ["grep -rn backlog docs", "grep -n tasks-axi adapters/agy/FACTS.md", "npm exec guild -- today", "npm exec guild -- request add \"x\" --project home", "git status"]) {
    const r = await claude("Bash", { command });
    assert.equal(r.stdout, "", command);
  }
});

test("unreadable input fails open: no opinion, one stderr line, exit 0", async () => {
  const r = await runGuild(["home-rail", "claude-code"], { input: "not json" });
  assert.equal(r.code, 0);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /guild home-rail/);
});

/** Run the Rail on one agy PreToolUse payload; agy always needs a decision back. */
async function agy(name: string, args: Record<string, unknown>, cwd = HOME_ROOT): Promise<{ decision?: string; reason?: string }> {
  const payload = { hookEventName: "PreToolUse", cwd, toolCall: { id: "1", name, args } };
  const r = await runGuild(["home-rail", "agy"], { input: JSON.stringify(payload) });
  assert.equal(r.code, 0, r.stderr);
  return JSON.parse(r.stdout) as { decision?: string; reason?: string };
}

test("agy: a Backlog edit or command is denied; anything else is ask, so the Master's prompt stays", async () => {
  const deny = [
    await agy("edit_file", { Path: join(HOME_ROOT, "backlog/backlog.md"), Target: "a", Replacement: "b" }),
    await agy("write_file", { Path: "backlog/x.md" }),
    await agy("run_command", { CommandLine: "cat backlog/backlog.md" }),
  ];
  for (const answer of deny) {
    assert.equal(answer.decision, "deny");
    assert.match(answer.reason ?? "", /guild request add/);
  }
  for (const answer of [
    await agy("edit_file", { Path: join(HOME_ROOT, "guild/src/cli.ts"), Target: "a", Replacement: "b" }),
    await agy("run_command", { CommandLine: "git status" }),
    await agy("read_file", { Path: join(HOME_ROOT, "backlog/backlog.md") }),
  ]) {
    assert.deepEqual(answer, { decision: "ask" });
  }
});

test("agy: unreadable input still gets ask, never {} (which agy reads as deny)", async () => {
  const r = await runGuild(["home-rail", "agy"], { input: "not json" });
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), { decision: "ask" });
  assert.match(r.stderr, /guild home-rail/);
});

test("an unknown harness exits 1 and names the known ones", async () => {
  const r = await runGuild(["home-rail", "vim"], { input: "{}" });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /claude-code/);
});

test("the Home's .claude/settings.json runs the Rail before every edit and shell tool", () => {
  const settings = JSON.parse(readFileSync(join(HOME_ROOT, ".claude/settings.json"), "utf8")) as {
    hooks?: { PreToolUse?: Array<{ matcher?: string; hooks?: Array<{ command?: string }> }> };
  };
  const entry = settings.hooks?.PreToolUse?.find((e) => e.hooks?.some((h) => h.command?.includes("home-rail claude-code")));
  assert.ok(entry, "a PreToolUse entry runs guild home-rail claude-code");
  for (const tool of ["Edit", "Write", "MultiEdit", "NotebookEdit", "Bash"]) {
    assert.ok(new RegExp(`^(?:${entry.matcher ?? ""})$`).test(tool), `matcher covers ${tool}`);
  }
});

test("home-rail supports --harness claude-code and --harness opencode", async () => {
  const target = join(HOME_ROOT, "backlog/backlog.json");
  const cc = await runGuild(["home-rail", "--harness", "claude-code"], {
    input: JSON.stringify({ tool_name: "Write", tool_input: { file_path: target } }),
  });
  assert.equal(cc.code, 0, cc.stderr);
  assert.match(cc.stdout, /deny/);

  const oc = await runGuild(["home-rail", "--harness", "opencode"], {
    input: JSON.stringify({ tool: "write", args: { filePath: target } }),
  });
  assert.equal(oc.code, 0, oc.stderr);
  assert.match(oc.stdout, /deny/);
});
