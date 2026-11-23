// PostToolUse lint Rail (ticket 08): after a Worker edits a file,
// `guild hook post-tool-use` lints that file with the Project's own lint
// command (`checks/lint.json`) and hands back only terse file:line findings.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { createFixtureProject, runGuild, type FixtureProject } from "./harness.ts";

// Fake linter: flags every line containing "TODO" as `<file>:<line>: no TODOs`, exits 1 if any.
const FAKE_LINT = `#!/bin/sh
grep -n TODO "$1" | cut -d: -f1 | while read -r n; do echo "$1:$n: no TODOs left in code"; done | grep . && exit 1
exit 0
`;

function lintedProject(lintConfig: unknown | null = { command: ["sh", "checks/fake-lint.sh", "{file}"] }): FixtureProject {
  return createFixtureProject({
    files: {
      "src/app.ts": "export {};\n",
      "checks/fake-lint.sh": FAKE_LINT,
      ...(lintConfig === null ? {} : { "checks/lint.json": JSON.stringify(lintConfig) }),
    },
  });
}

const project = lintedProject();

/**
 * Send one PostToolUse payload as agy shapes it; return the parsed answer.
 * GUILD_PROJECT_DIR is `p` ("" with `projectDir: ""`); agy's `cwd` is `agyCwd`, which may differ.
 */
async function postToolUse(
  p: FixtureProject,
  tool: string,
  args: Record<string, unknown>,
  opts: { agyCwd?: string; projectDir?: string } = {},
): Promise<Record<string, any>> {
  const agyCwd = opts.agyCwd ?? p.dir;
  const payload = {
    conversationId: "conv-1",
    hookEventName: "PostToolUse",
    workspacePaths: [agyCwd],
    cwd: agyCwd,
    stepIdx: 4,
    toolCall: { id: "call-1", name: tool, args },
  };
  const env = { GUILD_ROLE: "builder", GUILD_TICKET: "T-1", GUILD_PROJECT_DIR: opts.projectDir ?? p.dir };
  const r = await runGuild(["hook", "post-tool-use"], { cwd: p.dir, input: JSON.stringify(payload), env });
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.trim().split("\n");
  assert.equal(lines.length, 1, `stdout must be one JSON line, got: ${r.stdout}`);
  return JSON.parse(lines[0]);
}

/** The text guild hands back to the Worker (agy: an injected system message), or undefined. */
function feedback(out: Record<string, any>): string | undefined {
  return out.injectSteps?.[0]?.systemMessage?.systemMessage;
}

async function editAndLint(p: FixtureProject, file: string, content: string): Promise<Record<string, any>> {
  p.write(file, content);
  return postToolUse(p, "write_to_file", { TargetFile: join(p.dir, file), CodeContent: content });
}

test("a clean edited file gives no output", async () => {
  const out = await editAndLint(project, "src/app.ts", "export const ok = 1;\n");
  assert.deepEqual(out, {});
});

test("findings come back to the Worker, short and pointing at file and line", async () => {
  const out = await editAndLint(project, "src/app.ts", "export const a = 1;\n// TODO: fix\n");
  const text = feedback(out);
  assert.ok(text, JSON.stringify(out));
  assert.match(text, /^src\/app\.ts:2: no TODOs left in code$/m);
  assert.ok(text.split("\n").length <= 3, `findings must be terse, got:\n${text}`);
});

test("the lint command comes from the Project's checks/lint.json", async () => {
  // A Project whose config runs a different linter gets that linter's findings.
  const other = lintedProject({ command: ["sh", "-c", 'echo "$0:1: flagged by the other linter"; exit 1', "{file}"] });
  const text = feedback(await editAndLint(other, "src/app.ts", "export const ok = 1;\n"));
  assert.equal(text?.split("\n").at(-1), "src/app.ts:1: flagged by the other linter");
});

test("a Project with no lint config gets no per-edit lint", async () => {
  const bare = lintedProject(null);
  assert.deepEqual(await editAndLint(bare, "src/app.ts", "// TODO\n"), {});
});

test("a tool that writes no file is not linted", async () => {
  assert.deepEqual(await postToolUse(project, "view_file", { AbsolutePath: join(project.dir, "src/app.ts") }), {});
});

test("many findings are capped so the Worker's context stays small", async () => {
  const out = await editAndLint(project, "src/many.ts", "// TODO\n".repeat(40));
  const lines = feedback(out)!.split("\n");
  assert.ok(lines.length <= 12, `got ${lines.length} lines`);
  assert.match(lines.at(-1)!, /more/);
});

test("the Project is GUILD_PROJECT_DIR: a relative path is linted there even when agy's cwd is another folder", async () => {
  const elsewhere = lintedProject(null);
  project.write("src/rel.ts", "// TODO here\n");
  const text = feedback(await postToolUse(project, "edit_file", { Path: "src/rel.ts" }, { agyCwd: elsewhere.dir }));
  assert.match(text ?? "", /^src\/rel\.ts:1: no TODOs/m);
});

test("without GUILD_PROJECT_DIR nothing is linted", async () => {
  project.write("src/unset.ts", "// TODO\n");
  assert.deepEqual(await postToolUse(project, "edit_file", { Path: join(project.dir, "src/unset.ts") }, { projectDir: "" }), {});
});

test("a lint command that can't run says so in one line instead of passing silently", async () => {
  const broken = lintedProject({ command: ["no-such-linter-xyz", "{file}"] });
  const text = feedback(await editAndLint(broken, "src/app.ts", "export {};\n"));
  assert.match(text ?? "", /src\/app\.ts: lint could not run/);
});
