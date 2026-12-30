/**
 * agy Adapter (ticket 10): `guild adapter install agy` wires the Home into agy
 * (Rails as hooks, one custom agent per Role, skills) and links the Home's
 * skills into Claude Code. Always run against a fresh temp HOME; agy never runs.
 */
import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, HOME_ROOT, runGuild, tempDir } from "../harness.ts";

const PLUGIN = ".gemini/config/plugins/guildhall";

/** Parse a JSON file as the shape the test expects. */
function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

type SkillsJson = { entries: { path: string }[] };
type Manifest = { version: string; description: string };

test("install leaves no guild hooks in the global plugin, keeps the Role agents, and removes a guild hook an earlier install left", async () => {
  const home = tempDir("guild-home-");
  const pluginHooks = join(home, PLUGIN, "hooks.json");
  mkdirSync(dirname(pluginHooks), { recursive: true });
  const mine = { Stop: [{ type: "command", command: "mine.sh" }] };
  writeFileSync(pluginHooks, JSON.stringify({ guild: { PreToolUse: [{ matcher: "*", hooks: [{ command: "guild hook pre-tool-use" }] }] }, mine }));

  const r = await runGuild(["adapter", "install", "agy"], { env: { HOME: home } });
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(readJson(pluginHooks), { mine }, "the guild hook is gone; other hooks in the plugin stay");
  assert.ok(existsSync(join(home, PLUGIN, "agents/builder.md")));

  /** A fresh install writes no hooks file at all. */
  const fresh = await runGuild(["adapter", "install", "agy"]);
  assert.equal(fresh.code, 0, fresh.stderr);
  assert.ok(!existsSync(join(fresh.home, PLUGIN, "hooks.json")));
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
  assert.deepEqual(readdirSync(agentsDir).sort(), ["builder.md", "check-maker.md", "home-builder.md", "reviewer.md", "verifier-keeper.md"]);

  const builder = parseAgent(readFileSync(join(agentsDir, "builder.md"), "utf8"));
  assert.match(builder.front, /^name: builder$/m);
  assert.match(builder.front, /^description: "You are a Builder: a Worker that changes a Project's app code/m);
  assert.match(builder.front, /^mainAgent: true$/m);
  assert.match(builder.front, /^tools: \[.*\bwrite_file\b.*\]$/m);
  assert.equal(builder.body, readFileSync(join(HOME_ROOT, "roles/builder/builder.md"), "utf8"));

  /** The Reviewer may not write files, so it gets no file-writing tools. */
  const reviewer = parseAgent(readFileSync(join(agentsDir, "reviewer.md"), "utf8"));
  assert.match(reviewer.front, /^name: reviewer$/m);
  assert.match(reviewer.front, /^tools: \[.*\bread_file\b.*\]$/m);
  assert.doesNotMatch(reviewer.front, /edit_file|write_file/);
});

const HOME_SKILLS = ["create-verification-skill", "maintain-verification-skill", "tdd"];
/** The Home's own skills (not from pstack) are linked under their own name. */
const OWN_SKILLS = ["design-principles", "empirical-research", "guild-tickets", "project-goals", "project-onboard"];

test("install points agy at the Home's skills and links them into Claude Code as pstack-<skill>", async () => {
  const r = await runGuild(["adapter", "install", "agy"]);
  assert.equal(r.code, 0, r.stderr);

  const skillsJson = readJson<SkillsJson>(join(r.home, ".gemini/config/skills.json"));
  assert.deepEqual(skillsJson, { entries: [{ path: join(HOME_ROOT, "skills") }] });

  const claudeSkills = join(r.home, ".claude/skills");
  assert.deepEqual(readdirSync(claudeSkills).sort(), [...OWN_SKILLS, ...HOME_SKILLS.map((s) => `pstack-${s}`)].sort());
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
  write(".claude/skills/pstack-tdd/SKILL.md", "the Master's own tdd\n");
  mkdirSync(join(home, ".claude/skills/no-mistakes"));

  const r = await runGuild(["adapter", "install", "agy"], { env: { HOME: home } });

  assert.equal(r.code, 1, "a conflict must not look like success");
  assert.match(r.stdout, /^conflict .*pstack-tdd/m);
  assert.equal(readFileSync(join(home, ".claude/skills/pstack-tdd/SKILL.md"), "utf8"), "the Master's own tdd\n");
  assert.ok(lstatSync(join(home, ".claude/skills/pstack-create-verification-skill")).isSymbolicLink(), "the other skills are still linked");
  assert.ok(existsSync(join(home, ".claude/skills/no-mistakes")));

  assert.equal(readFileSync(join(home, ".gemini/config/hooks.json"), "utf8"), globalHooks);
  assert.deepEqual(readJson<SkillsJson>(join(home, ".gemini/config/skills.json")).entries, [
    { path: "~/my-skills" },
    { path: join(HOME_ROOT, "skills") },
  ]);
});

test("install writes only the plugin, skills.json and skill links, and no credentials", async () => {
  const r = await runGuild(["adapter", "install", "agy"]);
  assert.equal(r.code, 0, r.stderr);
  /** Every path in HOME, not descending into links (they point into the Home). */
  const walk = (rel: string): string[] =>
    readdirSync(join(r.home, rel)).flatMap((name) => {
      const path = rel ? `${rel}/${name}` : name;
      return lstatSync(join(r.home, path)).isDirectory() ? [path, ...walk(path)] : [path];
    });
  const written = walk("").sort();
  assert.deepEqual(written, [
    ".claude",
    ".claude/skills",
    ...OWN_SKILLS.map((s) => `.claude/skills/${s}`),
    ...HOME_SKILLS.map((s) => `.claude/skills/pstack-${s}`),
    ".gemini",
    ".gemini/config",
    ".gemini/config/plugins",
    ".gemini/config/plugins/guildhall",
    ".gemini/config/plugins/guildhall/agents",
    ".gemini/config/plugins/guildhall/agents/builder.md",
    ".gemini/config/plugins/guildhall/agents/check-maker.md",
    ".gemini/config/plugins/guildhall/agents/home-builder.md",
    ".gemini/config/plugins/guildhall/agents/reviewer.md",
    ".gemini/config/plugins/guildhall/agents/verifier-keeper.md",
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
  const manifest = readJson<Manifest>(join(r.home, ".gemini/config/plugins/guildhall/plugin.json"));
  const pkg = readJson<{ version: string }>(join(HOME_ROOT, "package.json"));
  assert.equal(manifest.version, pkg.version);
});

test("the plugin describes what it holds now (Role agents, no hooks), replacing an earlier install's description", async () => {
  const home = tempDir("guild-home-");
  const manifestPath = join(home, PLUGIN, "plugin.json");
  mkdirSync(dirname(manifestPath), { recursive: true });
  writeFileSync(manifestPath, JSON.stringify({ name: "guildhall", description: "Guildhall: Rails as hooks and one agent per Role" }));
  const r = await runGuild(["adapter", "install", "agy"], { env: { HOME: home } });
  assert.equal(r.code, 0, r.stderr);
  const { description } = readJson<Manifest>(manifestPath);
  assert.match(description, /one agent per Role/);
  assert.doesNotMatch(description, /hooks|Rails/);
});
