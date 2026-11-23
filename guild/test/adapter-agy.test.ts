// agy Adapter (ticket 10): `guild adapter install agy` wires the Home into agy
// (Rails as hooks, one custom agent per Role, skills) and links the Home's
// skills into Claude Code. Always run against a fresh temp HOME; agy never runs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { HOME_ROOT, runGuild, tempDir } from "./harness.ts";

const PLUGIN = ".gemini/config/plugins/guildhall";

function readJson(path: string): any {
  return JSON.parse(readFileSync(path, "utf8"));
}

/** Run one registered hook command the way agy does (`sh -c`, cwd = folder of hooks.json). */
function runHookCommand(command: string, cwd: string, input: string, env: Record<string, string>) {
  return spawnSync("sh", ["-c", command], { cwd, input, encoding: "utf8", env: { ...process.env, ...env } });
}

test("install registers the three Rails as agy hooks that run guild", async () => {
  const r = await runGuild(["adapter", "install", "agy"]);
  assert.equal(r.code, 0, r.stderr);
  const pluginDir = join(r.home, PLUGIN);
  const hooks = readJson(join(pluginDir, "hooks.json")).guild;

  const pre = hooks.PreToolUse[0];
  const post = hooks.PostToolUse[0];
  assert.equal(pre.matcher, "*");
  assert.equal(post.matcher, "*");
  assert.equal(hooks.Stop.length, 1);

  // The PreToolUse command really reaches guild's Rail: a Worker (badge set) with no Role is denied a write.
  const write = JSON.stringify({
    hookEventName: "PreToolUse",
    cwd: tempDir("agy-cwd-"),
    toolCall: { id: "1", name: "write_file", args: { TargetFile: "/tmp/x.ts" } },
  });
  const out = runHookCommand(pre.hooks[0].command, pluginDir, write, { GUILD_ROLE: "", GUILD_TICKET: "T-1" });
  assert.equal(out.status, 0, out.stderr);
  assert.equal(JSON.parse(out.stdout).decision, "deny");

  // PostToolUse and Stop reach guild too: a non-write tool and a stop with no Ticket answer {}.
  const read = JSON.stringify({ hookEventName: "PostToolUse", cwd: pluginDir, toolCall: { id: "2", name: "view_file", args: {} } });
  assert.deepEqual(JSON.parse(runHookCommand(post.hooks[0].command, pluginDir, read, {}).stdout), {});
  const stopOut = runHookCommand(hooks.Stop[0].command, pluginDir, JSON.stringify({ terminationReason: "NO_TOOL_CALL" }), { GUILD_TICKET: "" });
  assert.equal(stopOut.status, 0, stopOut.stderr);
  assert.deepEqual(JSON.parse(stopOut.stdout), {});
  assert.match(hooks.Stop[0].command, /hook stop$/);
  assert.match(post.hooks[0].command, /hook post-tool-use$/);
});

/** Split an agent .md into its frontmatter lines and body. */
function parseAgent(text: string) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  assert.ok(m, `agent file has no frontmatter:\n${text}`);
  return { front: m[1], body: m[2] };
}

test("install creates one agy main agent per Role, named after it, with the Role's instructions", async () => {
  const r = await runGuild(["adapter", "install", "agy"]);
  assert.equal(r.code, 0, r.stderr);
  const agentsDir = join(r.home, PLUGIN, "agents");
  assert.deepEqual(readdirSync(agentsDir).sort(), ["builder.md", "check-maker.md", "reviewer.md", "verifier-keeper.md"]);

  const builder = parseAgent(readFileSync(join(agentsDir, "builder.md"), "utf8"));
  assert.match(builder.front, /^name: builder$/m);
  assert.match(builder.front, /^description: "You are a Builder: a Worker that changes a Project's app code/m);
  assert.match(builder.front, /^mainAgent: true$/m);
  assert.match(builder.front, /^tools: \[.*\bwrite_file\b.*\]$/m);
  assert.equal(builder.body, readFileSync(join(HOME_ROOT, "roles/builder.md"), "utf8"));

  // The Reviewer may not write files, so it gets no file-writing tools.
  const reviewer = parseAgent(readFileSync(join(agentsDir, "reviewer.md"), "utf8"));
  assert.match(reviewer.front, /^name: reviewer$/m);
  assert.match(reviewer.front, /^tools: \[.*\bread_file\b.*\]$/m);
  assert.doesNotMatch(reviewer.front, /edit_file|write_file/);
});

const HOME_SKILLS = ["create-verification-skill", "maintain-verification-skill", "swarm", "tdd"];

test("install points agy at the Home's skills and links them into Claude Code as pstack-<skill>", async () => {
  const r = await runGuild(["adapter", "install", "agy"]);
  assert.equal(r.code, 0, r.stderr);

  const skillsJson = readJson(join(r.home, ".gemini/config/skills.json"));
  assert.deepEqual(skillsJson, { entries: [{ path: join(HOME_ROOT, "skills") }] });

  const claudeSkills = join(r.home, ".claude/skills");
  assert.deepEqual(readdirSync(claudeSkills).sort(), HOME_SKILLS.map((s) => `pstack-${s}`));
  for (const skill of HOME_SKILLS) {
    assert.equal(readlinkSync(join(claudeSkills, `pstack-${skill}`)), join(HOME_ROOT, "skills", skill));
  }
  assert.equal(
    readFileSync(join(claudeSkills, "pstack-tdd/SKILL.md"), "utf8"),
    readFileSync(join(HOME_ROOT, "skills/tdd/SKILL.md"), "utf8"),
  );
});

test("install merges into the Master's own config and never replaces what isn't guild's", async () => {
  const home = tempDir("guild-home-");
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(home, path)), { recursive: true });
    writeFileSync(join(home, path), content);
  };
  const globalHooks = JSON.stringify({ herdr: { PreInvocation: [{ type: "command", command: "herdr.sh" }] } });
  write(".gemini/config/hooks.json", globalHooks);
  write(".gemini/config/skills.json", JSON.stringify({ entries: [{ path: "~/my-skills" }] }));
  write(`${PLUGIN}/hooks.json`, JSON.stringify({ mine: { Stop: [{ type: "command", command: "mine.sh" }] } }));
  write(".claude/skills/pstack-swarm/SKILL.md", "the Master's own swarm\n");
  mkdirSync(join(home, ".claude/skills/no-mistakes"));

  const r = await runGuild(["adapter", "install", "agy"], { env: { HOME: home } });

  assert.equal(r.code, 1, "a conflict must not look like success");
  assert.match(r.stdout, /^conflict .*pstack-swarm/m);
  assert.equal(readFileSync(join(home, ".claude/skills/pstack-swarm/SKILL.md"), "utf8"), "the Master's own swarm\n");
  assert.ok(lstatSync(join(home, ".claude/skills/pstack-tdd")).isSymbolicLink(), "the other skills are still linked");
  assert.ok(existsSync(join(home, ".claude/skills/no-mistakes")));

  assert.equal(readFileSync(join(home, ".gemini/config/hooks.json"), "utf8"), globalHooks);
  assert.deepEqual(readJson(join(home, ".gemini/config/skills.json")).entries, [
    { path: "~/my-skills" },
    { path: join(HOME_ROOT, "skills") },
  ]);
  const pluginHooks = readJson(join(home, PLUGIN, "hooks.json"));
  assert.deepEqual(pluginHooks.mine, { Stop: [{ type: "command", command: "mine.sh" }] });
  assert.ok(pluginHooks.guild.Stop);
});

test("install writes only the plugin, skills.json and skill links, and no credentials", async () => {
  const r = await runGuild(["adapter", "install", "agy"]);
  assert.equal(r.code, 0, r.stderr);
  // Every path in HOME, not descending into links (they point into the Home).
  const walk = (rel: string): string[] =>
    readdirSync(join(r.home, rel)).flatMap((name) => {
      const path = rel ? `${rel}/${name}` : name;
      return lstatSync(join(r.home, path)).isDirectory() ? [path, ...walk(path)] : [path];
    });
  const written = walk("").sort();
  assert.deepEqual(written, [
    ".claude",
    ".claude/skills",
    ...HOME_SKILLS.map((s) => `.claude/skills/pstack-${s}`),
    ".gemini",
    ".gemini/config",
    ".gemini/config/plugins",
    ".gemini/config/plugins/guildhall",
    ".gemini/config/plugins/guildhall/agents",
    ".gemini/config/plugins/guildhall/agents/builder.md",
    ".gemini/config/plugins/guildhall/agents/check-maker.md",
    ".gemini/config/plugins/guildhall/agents/reviewer.md",
    ".gemini/config/plugins/guildhall/agents/verifier-keeper.md",
    ".gemini/config/plugins/guildhall/hooks.json",
    ".gemini/config/plugins/guildhall/plugin.json",
    ".gemini/config/skills.json",
  ]);
});

test("a second install changes nothing and says so", async () => {
  const first = await runGuild(["adapter", "install", "agy"]);
  assert.equal(first.code, 0, first.stderr);
  assert.notEqual(first.stdout.trim(), "no changes");
  const second = await runGuild(["adapter", "install", "agy"], { env: { HOME: first.home } });
  assert.equal(second.code, 0, second.stderr);
  assert.equal(second.stdout.trim(), "no changes");
});

test("the installed plugin carries the Home's version, so `agy plugin validate --strict` passes", async () => {
  const r = await runGuild(["adapter", "install", "agy"]);
  const manifest = readJson(join(r.home, ".gemini/config/plugins/guildhall/plugin.json"));
  const pkg = JSON.parse(readFileSync(join(HOME_ROOT, "package.json"), "utf8"));
  assert.equal(manifest.version, pkg.version);
});
