/**
 * agy Worker hooks (ticket 14): `guild adapter worker-hooks agy <dir>` writes
 * the Rails into one Worker's folder as `<dir>/.agents/hooks.json`, agy's
 * workspace hooks file, and hides it from git. agy never runs: each registered
 * command is run the way agy runs it (`sh -c`, cwd = the folder holding hooks.json).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createFixtureProject, runGuild, tempDir, type FixtureProject } from "./harness.ts";

/** The shapes these tests expect guild to write and answer. */
type Handler = { command: string };
type GuildHooks = {
  PreToolUse: { matcher: string; hooks: Handler[] }[];
  PostToolUse: { matcher: string; hooks: Handler[] }[];
  PostInvocation: Handler[];
  Stop: Handler[];
};
/** A Worker hooks file: guild's entry, if written, next to the Project's own. */
type HooksFile = { guild?: GuildHooks } & Record<string, unknown>;
type HookAnswer = Record<string, string>;
type GateRecord = { ticket: string; status: string };

function readHooksFile(path: string): HooksFile {
  return JSON.parse(readFileSync(path, "utf8")) as HooksFile;
}

let worktrees = 0;
/** A Worker's folder: a fresh worktree on its own branch off the fixture's base. */
function workerFolder(project: FixtureProject): string {
  const dir = join(tempDir("guild-worker-"), "wt");
  project.git("worktree", "add", "-q", "-b", `ticket-${++worktrees}`, dir, project.baseSha);
  return dir;
}

function git(dir: string, ...args: string[]): string {
  const r = spawnSync("git", args, { cwd: dir, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

/** Run one registered hook command the way agy does. */
function runHook(command: string, hooksDir: string, payload: unknown, env: Record<string, string>): HookAnswer {
  const r = spawnSync("sh", ["-c", command], { cwd: hooksDir, input: JSON.stringify(payload), encoding: "utf8", env: { ...process.env, ...env } });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as HookAnswer;
}

const project = createFixtureProject({ files: { "src/app.ts": "export {};\n", "eslint.config.js": "export default [];\n" } });

test("worker-hooks writes .agents/hooks.json whose every command reaches guild's Rails", async () => {
  const dir = workerFolder(project);
  const r = await runGuild(["adapter", "worker-hooks", "agy", dir]);
  assert.equal(r.code, 0, r.stderr);
  const hooksDir = join(dir, ".agents");
  const hooks = readHooksFile(join(hooksDir, "hooks.json")).guild;
  assert.ok(hooks, "hooks.json has guild's entry");
  assert.equal(hooks.PreToolUse[0].matcher, "*");
  assert.equal(hooks.PostToolUse[0].matcher, "*");
  assert.equal(hooks.PostInvocation.length, 1, "PostInvocation is flat: a list of handlers, no matcher");
  assert.equal(hooks.Stop.length, 1);

  const state = tempDir("guild-state-");
  /** agy's cwd may be another folder; the Rails go by GUILD_PROJECT_DIR. */
  const common = { cwd: project.dir, conversationId: "c-1" };
  const worker = { GUILD_TICKET: "T-14", GUILD_ROLE: "builder", GUILD_BASE: project.baseSha, GUILD_PROJECT_DIR: dir, GUILD_STATE: state };

  const pre = hooks.PreToolUse[0].hooks[0].command;
  const lintEdit = { ...common, hookEventName: "PreToolUse", toolCall: { id: "1", name: "edit_file", args: { Path: "eslint.config.js" } } };
  assert.equal(runHook(pre, hooksDir, lintEdit, worker).decision, "deny");
  const read = { ...common, hookEventName: "PreToolUse", toolCall: { id: "2", name: "read_file", args: { Path: "src/app.ts" } } };
  assert.deepEqual(runHook(pre, hooksDir, read, worker), { decision: "allow" });
  const notWorker = runHook(pre, hooksDir, read, { ...worker, GUILD_TICKET: "" });
  assert.equal(notWorker.decision, "deny");
  assert.match(notWorker.reason, /Runner/);

  const post = hooks.PostToolUse[0].hooks[0].command;
  assert.deepEqual(runHook(post, hooksDir, { ...read, hookEventName: "PostToolUse" }, worker), {});
  assert.deepEqual(runHook(hooks.PostInvocation[0].command, hooksDir, { ...common, hookEventName: "PostInvocation" }, worker), {});

  const stopAnswer = runHook(hooks.Stop[0].command, hooksDir, { ...common, hookEventName: "Stop", terminationReason: "NO_TOOL_CALL" }, worker);
  assert.deepEqual(stopAnswer, {});
  const records = readFileSync(join(state, "gate-requests.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as GateRecord);
  assert.equal(records.length, 1);
  assert.equal(records[0].ticket, "T-14");
  assert.equal(records[0].status, "gate requested", "the Worker hooks file itself is not a change the Gate refuses");
});

test("the Worker hooks file never shows in git status, and a commit of everything leaves it out", async () => {
  const dir = workerFolder(project);
  const r = await runGuild(["adapter", "worker-hooks", "agy", dir]);
  assert.equal(r.code, 0, r.stderr);
  assert.ok(existsSync(join(dir, ".agents/hooks.json")));
  assert.equal(git(dir, "status", "--porcelain", "--untracked-files=all"), "");
  git(dir, "add", "-A");
  assert.equal(git(dir, "diff", "--cached", "--name-only"), "");
});

test("a Project's own tracked .agents/hooks.json keeps its entries, and the merge never reaches a diff", async () => {
  const own = { "project-format": { PostToolUse: [{ matcher: "edit_file", hooks: [{ command: "./format.sh" }] }] } };
  const withHooks = createFixtureProject({ files: { "src/app.ts": "export {};\n", ".agents/hooks.json": JSON.stringify(own, null, 2) + "\n" } });
  const dir = workerFolder(withHooks);
  const r = await runGuild(["adapter", "worker-hooks", "agy", dir]);
  assert.equal(r.code, 0, r.stderr);
  const merged = readHooksFile(join(dir, ".agents/hooks.json"));
  assert.deepEqual(merged["project-format"], own["project-format"]);
  assert.ok(merged.guild?.PreToolUse);
  assert.equal(git(dir, "status", "--porcelain", "--untracked-files=all"), "");
  git(dir, "add", "-A");
  assert.equal(git(dir, "diff", "--cached", "--name-only"), "");
  /** The Project's other checkouts are untouched. */
  assert.deepEqual(readHooksFile(join(withHooks.dir, ".agents/hooks.json")), own);
});

test("a second run changes nothing and says so", async () => {
  const dir = workerFolder(project);
  assert.equal((await runGuild(["adapter", "worker-hooks", "agy", dir])).code, 0);
  const second = await runGuild(["adapter", "worker-hooks", "agy", dir]);
  assert.equal(second.code, 0, second.stderr);
  assert.equal(second.stdout.trim(), "no changes");
});

test("worker-hooks writes nothing in HOME", async () => {
  const dir = workerFolder(project);
  const r = await runGuild(["adapter", "worker-hooks", "agy", dir]);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(readdirSync(r.home), []);
});

test("a folder that is not a git checkout is refused, and nothing is written", async () => {
  const plain = tempDir("not-a-repo-");
  const r = await runGuild(["adapter", "worker-hooks", "agy", plain]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /not a git checkout/);
  assert.ok(!existsSync(join(plain, ".agents")));
  const missing = await runGuild(["adapter", "worker-hooks", "agy"]);
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /usage/);
});
