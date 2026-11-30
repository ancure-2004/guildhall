/**
 * PostToolUse lint Rail (tickets 08, 15): after a Worker edits a file,
 * `guild hook post-tool-use` lints that file with the Project's own lint
 * command (`checks/lint.json`) and saves only terse file:line findings for that
 * conversation; `guild hook post-invocation` hands them to the Worker's model
 * before its next call (agy drops anything PostToolUse answers, ticket 12).
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, test, createFixtureProject, runGuild, tempDir, type FixtureProject } from "../harness.ts";

/** Fake linter: flags every line containing "TODO" as `<file>:<line>: no TODOs`, exits 1 if any. */
const FAKE_LINT = `#!/bin/sh
grep -n TODO "$1" | cut -d: -f1 | while read -r n; do echo "$1:$n: no TODOs left in code"; done | grep . && exit 1
exit 0
`;

/** The lint command the Runner would pass each Project as GUILD_LINT (read at its base commit): what lintedProject was given. */
const LINTS = new Map<FixtureProject, string>();

function lintedProject(lintConfig: unknown = { command: ["sh", "checks/fake-lint.sh", "{file}"] }): FixtureProject {
  const p = createFixtureProject({
    files: {
      "src/app.ts": "export {};\n",
      "checks/fake-lint.sh": FAKE_LINT,
      ...(lintConfig === null ? {} : { "checks/lint.json": JSON.stringify(lintConfig) }),
    },
  });
  if (lintConfig !== null) LINTS.set(p, JSON.stringify(lintConfig));
  return p;
}

/** The GUILD_LINT a Worker of `p` has. */
const lintEnv = (p: FixtureProject): Record<string, string> => ({ GUILD_LINT: LINTS.get(p) ?? "" });

const project = lintedProject();
/** The Home's state folder for every hook call in this file. */
const STATE = tempDir("guild-state-");
const WORKER_ENV = { GUILD_ROLE: "builder", GUILD_TICKET: "T-1", GUILD_STATE: STATE };

let conversations = 0;
/** A fresh agy conversationId, so tests never share saved findings. */
const newConversation = () => `conv-${++conversations}`;
/** The conversation the helpers use by default; each test starts its own. */
let conv = newConversation();
beforeEach(() => {
  conv = newConversation();
});

/** A hook's answer: `{}`, or post-invocation's injected system message. */
type HookAnswer = { injectSteps?: { systemMessage?: { systemMessage?: unknown } }[] };

/** Run one hook; assert it exited 0 and printed exactly one JSON line; return the answer. */
async function hook(event: string, input: string, env: Record<string, string>): Promise<HookAnswer> {
  const r = await runGuild(["hook", event], { cwd: project.dir, input, env });
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.trim().split("\n");
  assert.equal(lines.length, 1, `stdout must be one JSON line, got: ${r.stdout}`);
  return JSON.parse(lines[0]) as HookAnswer;
}

/**
 * Send one PostToolUse payload as agy shapes it; return the parsed answer.
 * GUILD_PROJECT_DIR is `p` ("" with `projectDir: ""`); agy's `cwd` is `agyCwd`, which may differ.
 */
function postToolUse(
  p: FixtureProject,
  tool: string,
  args: Record<string, unknown>,
  opts: { agyCwd?: string; projectDir?: string; conversationId?: string } = {},
): Promise<HookAnswer> {
  const agyCwd = opts.agyCwd ?? p.dir;
  const payload = {
    conversationId: opts.conversationId ?? conv,
    hookEventName: "PostToolUse",
    workspacePaths: [agyCwd],
    cwd: agyCwd,
    stepIdx: 4,
    toolCall: { id: "call-1", name: tool, args },
  };
  return hook("post-tool-use", JSON.stringify(payload), { ...WORKER_ENV, ...lintEnv(p), GUILD_PROJECT_DIR: opts.projectDir ?? p.dir });
}

/** agy's PostInvocation (after the turn's tool calls finish, before the next model call), in the Worker folder `p`. */
function postInvocation(conversationId = conv, env: Record<string, string> = WORKER_ENV, p: FixtureProject = project): Promise<HookAnswer> {
  const payload = { conversationId, hookEventName: "PostInvocation", cwd: p.dir, invocationNum: 3, initialNumSteps: 10 };
  return hook("post-invocation", JSON.stringify(payload), { ...env, ...lintEnv(p), GUILD_PROJECT_DIR: p.dir });
}

/** What the Worker's model is told before its next call (one injected system message), or undefined. */
async function feedback(conversationId = conv, p: FixtureProject = project): Promise<string | undefined> {
  const out = await postInvocation(conversationId, WORKER_ENV, p);
  if (Object.keys(out).length === 0) return undefined;
  assert.equal(out.injectSteps?.length, 1, `findings arrive as one system message, got ${JSON.stringify(out)}`);
  const text = out.injectSteps?.[0]?.systemMessage?.systemMessage;
  assert.ok(typeof text === "string", "agy's systemMessage step needs a nested object");
  return text;
}

/** Write `file`, then run PostToolUse for it, which always answers `{}` (agy drops anything else). */
async function editAndLint(p: FixtureProject, file: string, content: string, conversationId = conv): Promise<void> {
  p.write(file, content);
  const out = await postToolUse(p, "write_to_file", { TargetFile: join(p.dir, file), CodeContent: content }, { conversationId });
  assert.deepEqual(out, {});
}

test("a clean edited file leaves nothing to tell the Worker", async () => {
  await editAndLint(project, "src/app.ts", "export const ok = 1;\n");
  assert.deepEqual(await postInvocation(), {});
});

test("findings reach the Worker before its next model call, short and pointing at file and line", async () => {
  await editAndLint(project, "src/app.ts", "export const a = 1;\n// TODO: fix\n");
  const text = await feedback();
  assert.ok(text);
  assert.match(text, /^src\/app\.ts:2: no TODOs left in code$/m);
  assert.ok(text.split("\n").length <= 3, `findings must be terse, got:\n${text}`);
});

test("saved findings are delivered once, then cleared", async () => {
  await editAndLint(project, "src/once.ts", "// TODO\n");
  assert.ok(await feedback());
  assert.deepEqual(await postInvocation(), {});
});

test("findings from several edits in one turn arrive together in one message", async () => {
  await editAndLint(project, "src/one.ts", "// TODO one\n");
  await editAndLint(project, "src/two.ts", "ok\n// TODO two\n");
  const text = await feedback();
  assert.match(text ?? "", /^src\/one\.ts:1: no TODOs/m);
  assert.match(text ?? "", /^src\/two\.ts:2: no TODOs/m);
});

test("overlapping PostToolUse hooks in one conversation lose no findings", async () => {
  const files = ["a", "b", "c", "d", "e", "f"].map((n) => `src/par-${n}.ts`);
  for (const f of files) project.write(f, "// TODO\n");
  const answers = await Promise.all(files.map((f) => postToolUse(project, "edit_file", { Path: f })));
  for (const out of answers) assert.deepEqual(out, {});
  const text = (await feedback()) ?? "";
  for (const f of files) assert.match(text, new RegExp(`^${f.replace(".", "\\.")}:1: no TODOs`, "m"));
});

test("a file edited again and now clean is not reported stale", async () => {
  await editAndLint(project, "src/fixed.ts", "// TODO\n");
  await editAndLint(project, "src/other.ts", "// TODO\n");
  await editAndLint(project, "src/fixed.ts", "export const fixed = 1;\n");
  const text = await feedback();
  assert.doesNotMatch(text ?? "", /src\/fixed\.ts/);
  assert.match(text ?? "", /^src\/other\.ts:1: no TODOs/m);
});

test("a file edited again keeps only its latest findings", async () => {
  await editAndLint(project, "src/again.ts", "// TODO a\n");
  await editAndLint(project, "src/again.ts", "ok\nok\n// TODO b\n");
  const text = await feedback();
  assert.doesNotMatch(text ?? "", /again\.ts:1:/);
  assert.match(text ?? "", /^src\/again\.ts:3: no TODOs/m);
});

test("findings of one conversation never reach another", async () => {
  const other = newConversation();
  await editAndLint(project, "src/mine.ts", "// TODO\n", other);
  assert.deepEqual(await postInvocation(), {});
  assert.match((await feedback(other)) ?? "", /src\/mine\.ts:1/);
});

test("without GUILD_TICKET (set only for Workers), post-invocation answers {} and leaves saved findings alone", async () => {
  await editAndLint(project, "src/not-worker.ts", "// TODO\n");
  assert.deepEqual(await postInvocation(conv, { ...WORKER_ENV, GUILD_TICKET: "" }), {});
  assert.match((await feedback()) ?? "", /src\/not-worker\.ts:1/);
});

test("delivered findings are gone: the next post-invocation has nothing to say", async () => {
  await editAndLint(project, "src/tidy.ts", "// TODO\n");
  await editAndLint(project, "src/tidy-too.ts", "// TODO\n");
  assert.ok(await feedback());
  assert.deepEqual(await postInvocation(), {});
});

test("a noted file fixed by a shell command before the next model call gets nothing", async () => {
  await editAndLint(project, "src/shell-fixed.ts", "// TODO\n");
  await editAndLint(project, "src/still-bad.ts", "// TODO\n");
  /** A change made by a shell command, e.g. `sed -i`, which PostToolUse never sees. */
  project.write("src/shell-fixed.ts", "export const fixed = 1;\n");
  const text = await feedback();
  assert.doesNotMatch(text ?? "", /shell-fixed/);
  assert.match(text ?? "", /^src\/still-bad\.ts:1: no TODOs/m);
});

test("a noted file deleted before the next model call gets nothing", async () => {
  await editAndLint(project, "src/deleted.ts", "// TODO\n");
  rmSync(join(project.dir, "src/deleted.ts"));
  assert.deepEqual(await postInvocation(), {});
});

test("a noted file changed by a shell command gets its current findings, not the saved ones", async () => {
  await editAndLint(project, "src/moved.ts", "// TODO\n");
  project.write("src/moved.ts", "ok\nok\n// TODO\n");
  const text = await feedback();
  assert.doesNotMatch(text ?? "", /moved\.ts:1:/);
  assert.match(text ?? "", /^src\/moved\.ts:3: no TODOs/m);
});

test("a Worker that stops leaves no findings for its conversation", async () => {
  await editAndLint(project, "src/stopped.ts", "// TODO\n");
  const payload = { conversationId: conv, hookEventName: "Stop", cwd: project.dir, terminationReason: "NO_TOOL_CALL", continuationActive: false };
  assert.deepEqual(await hook("stop", JSON.stringify(payload), { ...WORKER_ENV, GUILD_PROJECT_DIR: project.dir, GUILD_BASE: "" }), {});
  assert.deepEqual(await postInvocation(), {});
});

test("the lint command is the one the Runner passed in GUILD_LINT", async () => {
  /** A Project whose config runs a different linter gets that linter's findings. */
  const other = lintedProject({ command: ["sh", "-c", 'echo "$0:1: flagged by the other linter"; exit 1', "{file}"] });
  await editAndLint(other, "src/app.ts", "export const ok = 1;\n");
  assert.equal((await feedback(conv, other))?.split("\n").at(-1), "src/app.ts:1: flagged by the other linter");
});

test("the worktree's own checks/lint.json is never read: with no GUILD_LINT there is no lint, and a different one in the worktree changes nothing", async () => {
  const changed = lintedProject({ command: ["sh", "-c", 'echo "$0:1: from the worktree config"; exit 1', "{file}"] });
  const passed = JSON.stringify({ command: ["sh", "checks/fake-lint.sh", "{file}"] });
  changed.write("src/app.ts", "// TODO\n");
  const payload = { conversationId: conv, hookEventName: "PostToolUse", cwd: changed.dir, stepIdx: 4, toolCall: { id: "c", name: "edit_file", args: { Path: join(changed.dir, "src/app.ts") } } };
  await hook("post-tool-use", JSON.stringify(payload), { ...WORKER_ENV, GUILD_PROJECT_DIR: changed.dir });
  assert.deepEqual(await postInvocation(conv, WORKER_ENV, changed), {});
  await hook("post-tool-use", JSON.stringify(payload), { ...WORKER_ENV, GUILD_PROJECT_DIR: changed.dir, GUILD_LINT: passed });
  const text = await hook("post-invocation", JSON.stringify({ conversationId: conv, hookEventName: "PostInvocation", cwd: changed.dir, invocationNum: 3, initialNumSteps: 10 }), { ...WORKER_ENV, GUILD_PROJECT_DIR: changed.dir, GUILD_LINT: passed });
  assert.match(JSON.stringify(text), /no TODOs left in code/);
  assert.doesNotMatch(JSON.stringify(text), /from the worktree config/);
});

test("the lint command runs inside the Box: a write outside the worktree fails and its finding reaches the Worker", async () => {
  const outside = mkdtempSync("/var/tmp/guild-lint-outside-");
  try {
    const writer = lintedProject({ command: ["sh", "-c", `touch '${outside}/marker'`, "{file}"] });
    await editAndLint(writer, "src/app.ts", "export const ok = 1;\n");
    assert.match((await feedback(conv, writer)) ?? "", /Read-only file system/);
    assert.equal(existsSync(join(outside, "marker")), false, "the lint command wrote nothing outside the worktree");
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});

test("a Project with no lint config gets no per-edit lint", async () => {
  await editAndLint(lintedProject(null), "src/app.ts", "// TODO\n");
  assert.deepEqual(await postInvocation(), {});
});

test("a tool that writes no file is not linted", async () => {
  assert.deepEqual(await postToolUse(project, "view_file", { AbsolutePath: join(project.dir, "src/app.ts") }), {});
  assert.deepEqual(await postInvocation(), {});
});

test("many findings are capped so the Worker's context stays small", async () => {
  await editAndLint(project, "src/many.ts", "// TODO\n".repeat(40));
  const lines = (await feedback())!.split("\n");
  assert.ok(lines.length <= 12, `got ${lines.length} lines`);
  assert.match(lines.at(-1)!, /more/);
});

test("the Project is GUILD_PROJECT_DIR: a relative path is linted there even when agy's cwd is another folder", async () => {
  const elsewhere = lintedProject(null);
  project.write("src/rel.ts", "// TODO here\n");
  assert.deepEqual(await postToolUse(project, "edit_file", { Path: "src/rel.ts" }, { agyCwd: elsewhere.dir }), {});
  assert.match((await feedback()) ?? "", /^src\/rel\.ts:1: no TODOs/m);
});

test("without GUILD_PROJECT_DIR nothing is linted", async () => {
  project.write("src/unset.ts", "// TODO\n");
  assert.deepEqual(await postToolUse(project, "edit_file", { Path: join(project.dir, "src/unset.ts") }, { projectDir: "" }), {});
  assert.deepEqual(await postInvocation(), {});
});

test("a lint command that can't run says so in one line instead of passing silently", async () => {
  const broken = lintedProject({ command: ["no-such-linter-xyz", "{file}"] });
  await editAndLint(broken, "src/app.ts", "export {};\n");
  assert.match((await feedback(conv, broken)) ?? "", /src\/app\.ts: lint could not run/);
});

test("a pause (Stop with fullyIdle false) keeps the saved findings for the Worker's next model call", async () => {
  await editAndLint(project, "src/paused.ts", "// TODO\n");
  const payload = { conversationId: conv, hookEventName: "Stop", cwd: project.dir, terminationReason: "NO_TOOL_CALL", continuationActive: false, fullyIdle: false };
  assert.deepEqual(await hook("stop", JSON.stringify(payload), { ...WORKER_ENV, GUILD_PROJECT_DIR: project.dir, GUILD_BASE: "" }), {});
  assert.match((await feedback()) ?? "", /src\/paused\.ts:1/);
});
