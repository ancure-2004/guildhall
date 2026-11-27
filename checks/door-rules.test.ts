/**
 * The safe-door rules (ADR 0009 "Next", day-5 ticket 08): git runs only through guild/src/git-safe.ts, child
 * processes start only through the exec and Box modules, and `gh` is called only from the delivery modules.
 * Bad and good examples, run through the Home's real eslint config. Existing violations sit on allowed lists
 * (eslint-doors.js) that may only shrink: each listed file must still break its rule, and the lists have a cap.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ESLint } from "eslint";
import { GH_ALLOWED, GIT_ALLOWED, PROCESS_ALLOWED } from "../eslint-doors.js";

const HOME = join(import.meta.dirname, "..");
const eslint = new ESLint({ cwd: HOME });

/** The messages of rule `id` that eslint gives `code` if it were the file at `path` (relative to the Home). */
async function findings(id: string, path: string, code: string): Promise<string[]> {
  const results = await eslint.lintText(code, { filePath: join(HOME, path) });
  return results.flatMap((r) => r.messages).filter((m) => m.ruleId === id).map((m) => m.message);
}

/** A file that is on no list and no door: a plain module of the guild seam. */
const PLAIN = "guild/src/cli.ts";

const GIT_BAD: Record<string, string> = {
  "spawnSync": `import { spawnSync } from "node:child_process";\nexport const r = spawnSync("git", ["status"]);\n`,
  "exec": `export const r = exec("git", ["log"], "/", {});\ndeclare function exec(...a: unknown[]): unknown;\n`,
  "a path to git": `export const r = exec("/usr/bin/git", ["log"], "/", {});\ndeclare function exec(...a: unknown[]): unknown;\n`,
  "a shell string": `export const r = execSync("git status");\ndeclare function execSync(a: string): unknown;\n`,
  "boxed": `export const r = boxedCommand(["git", "bundle"], [], "/", {});\ndeclare function boxedCommand(...a: unknown[]): unknown;\n`,
  "a member call": `export const r = cp.spawn("git", []);\ndeclare const cp: { spawn(...a: unknown[]): unknown };\n`,
};
const GH_BAD: Record<string, string> = {
  "spawnSync": `export const r = spawnSync("gh", ["pr", "view"]);\ndeclare function spawnSync(...a: unknown[]): unknown;\n`,
  "exec": `export const r = exec("gh", ["api"], "/", {});\ndeclare function exec(...a: unknown[]): unknown;\n`,
  "boxed": `export const r = boxedCommand(["gh", "pr"], [], "/", {});\ndeclare function boxedCommand(...a: unknown[]): unknown;\n`,
};
const PROCESS_BAD: Record<string, string> = {
  "named import": `import { spawn } from "node:child_process";\nexport { spawn };\n`,
  "plain module name": `import { spawnSync } from "child_process";\nexport { spawnSync };\n`,
  "namespace import": `import * as cp from "node:child_process";\nexport { cp };\n`,
  "default import": `import cp from "node:child_process";\nexport { cp };\n`,
  "dynamic import": `export async function load() {\n  return import("node:child_process");\n}\n`,
  "require": `declare function require(name: string): unknown;\nexport const cp = require("node:child_process");\n`,
};

test("bad: git called outside git-safe.ts fails lint, naming git-safe.ts", async () => {
  for (const [name, code] of Object.entries(GIT_BAD)) {
    for (const path of [PLAIN, "adapters/agy/install.ts"]) {
      const found = await findings("guild/git-door", path, code);
      assert.equal(found.length, 1, `${path}: ${name}: ${JSON.stringify(found)}`);
      assert.match(found[0], /guild\/src\/git-safe\.ts/);
    }
  }
});

test("good: git-safe.ts may call git, and other programs are not git", async () => {
  const code = GIT_BAD.spawnSync;
  assert.deepEqual(await findings("guild/git-door", "guild/src/git-safe.ts", code), []);
  const other = `export const r = exec("gitk", []);\nexport const s = exec("ls", ["git"]);\nexport const t = boxedCommand(["npm", "git"], [], "/", {});\ndeclare function exec(...a: unknown[]): unknown;\ndeclare function boxedCommand(...a: unknown[]): unknown;\n`;
  assert.deepEqual(await findings("guild/git-door", PLAIN, other), []);
  assert.deepEqual(await findings("guild/git-door", PLAIN, `export const git = ["status"];\n`), []);
});

test("bad: gh called outside the delivery modules fails lint, naming them", async () => {
  for (const [name, code] of Object.entries(GH_BAD)) {
    for (const path of [PLAIN, "guild/src/runner.ts", "adapters/agy/install.ts"]) {
      const found = await findings("guild/gh-door", path, code);
      assert.equal(found.length, 1, `${path}: ${name}: ${JSON.stringify(found)}`);
      assert.match(found[0], /guild\/src\/delivery/);
    }
  }
});

test("good: the delivery modules may call gh, and other programs are not gh", async () => {
  for (const path of ["guild/src/delivery.ts", "guild/src/delivery-evidence.ts"]) {
    assert.deepEqual(await findings("guild/gh-door", path, GH_BAD.exec), [], path);
  }
  const other = `export const r = exec("ghc", []);\nexport const s = exec("ls", ["gh"]);\ndeclare function exec(...a: unknown[]): unknown;\n`;
  assert.deepEqual(await findings("guild/gh-door", PLAIN, other), []);
});

test("bad: node:child_process outside the exec and Box modules fails lint, naming them", async () => {
  for (const [name, code] of Object.entries(PROCESS_BAD)) {
    for (const path of [PLAIN, "guild/src/commands/today.ts", "adapters/agy/install.ts"]) {
      const found = await findings("guild/process-door", path, code);
      assert.equal(found.length, 1, `${path}: ${name}: ${JSON.stringify(found)}`);
      assert.match(found[0], /guild\/src\/runner-steps\.ts/);
    }
  }
});

test("good: the exec and Box modules may start processes, and type-only imports are fine anywhere", async () => {
  for (const path of ["guild/src/runner-steps.ts", "guild/src/git-safe.ts"]) {
    assert.deepEqual(await findings("guild/process-door", path, PROCESS_BAD["named import"]), [], path);
    assert.deepEqual(await findings("guild/process-door", path, PROCESS_BAD["dynamic import"]), [], path);
  }
  const types = `import type { ChildProcess } from "node:child_process";\nimport { type SpawnOptions } from "node:child_process";\nexport type T = [ChildProcess, SpawnOptions];\n`;
  assert.deepEqual(await findings("guild/process-door", PLAIN, types), []);
});

/** The source of a Home file (relative path). */
function source(path: string): string {
  return readFileSync(join(HOME, path), "utf8");
}

const LISTS: Record<string, { allowed: string[]; broken: RegExp; cap: number }> = {
  "guild/process-door": { allowed: PROCESS_ALLOWED, broken: /^import (?!type )[^;]*from "(node:)?child_process"/m, cap: 11 },
  "guild/git-door": { allowed: GIT_ALLOWED, broken: /["']git["']/, cap: 2 },
  "guild/gh-door": { allowed: GH_ALLOWED, broken: /["']gh["']/, cap: 2 },
};

test("the allowed lists only shrink: each listed file still breaks its rule, and a list never grows past its cap", () => {
  for (const [id, { allowed, broken, cap }] of Object.entries(LISTS)) {
    assert.ok(allowed.length <= cap, `${id}: the allowed list grew to ${allowed.length}; the cap is ${cap}. Route the new code through the door instead.`);
    for (const file of allowed) {
      assert.match(source(file), broken, `${id}: ${file} no longer breaks the rule: remove it from the allowed list in eslint-doors.js and lower the cap here.`);
    }
  }
});
