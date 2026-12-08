/**
 * The safe-door rules (ADR 0009 "Next", day-5 ticket 08): git runs only through guild/src/sandbox/git-safe.ts, child
 * processes start only through the exec and Box modules, and `gh` is called only from the delivery modules.
 * Bad and good examples, run through the Home's real eslint config. Existing violations sit on allowed lists
 * (eslint-doors.js) that may only shrink: each listed file must still break its rule, and the lists have a cap.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ESLint, Linter } from "eslint";
import tseslint from "typescript-eslint";
import { DOORS, doorRules } from "../eslint-doors.js";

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
  "a namespace member call": `import * as cp from "node:child_process";\nexport const r = cp.spawn("git", []);\n`,
  "an aliased import": `import { spawnSync as run } from "node:child_process";\nexport const r = run("git", ["status"]);\n`,
  "an alias variable": `import { spawnSync } from "node:child_process";\nconst run = spawnSync;\nexport const r = run("git", ["status"]);\n`,
  "a command object": `export const command = { file: "git", args: ["status"] };\n`,
};
const GH_BAD: Record<string, string> = {
  "spawnSync": `export const r = spawnSync("gh", ["pr", "view"]);\ndeclare function spawnSync(...a: unknown[]): unknown;\n`,
  "exec": `export const r = exec("gh", ["api"], "/", {});\ndeclare function exec(...a: unknown[]): unknown;\n`,
  "an aliased import": `import { spawnSync as run } from "node:child_process";\nexport const r = run("gh", ["pr"]);\n`,
  "boxed": `export const r = boxedCommand(["gh", "pr"], [], "/", {});\ndeclare function boxedCommand(...a: unknown[]): unknown;\n`,
};
const PROCESS_BAD: Record<string, string> = {
  "named import": `import { spawn } from "node:child_process";\nexport { spawn };\n`,
  "plain module name": `import { spawnSync } from "child_process";\nexport { spawnSync };\n`,
  "namespace import": `import * as cp from "node:child_process";\nexport { cp };\n`,
  "default import": `import cp from "node:child_process";\nexport { cp };\n`,
  "dynamic import": `export async function load() {\n  return import("node:child_process");\n}\n`,
  "re-export": `export { spawn } from "node:child_process";\n`,
  "export all": `export * from "node:child_process";\n`,
  "getBuiltinModule": `export const cp = process.getBuiltinModule("child_process");\n`,
  "createRequire": `import { createRequire } from "node:module";\nexport const cp = createRequire(import.meta.url)("node:child_process");\n`,
  "require": `declare function require(name: string): unknown;\nexport const cp = require("node:child_process");\n`,
};

test("bad: git called outside git-safe.ts fails lint, naming git-safe.ts", async () => {
  for (const [name, code] of Object.entries(GIT_BAD)) {
    for (const path of [PLAIN, "adapters/agy/install.ts"]) {
      const found = await findings("guild/git-door", path, code);
      assert.equal(found.length, 1, `${path}: ${name}: ${JSON.stringify(found)}`);
      assert.match(found[0], /guild\/src\/sandbox\/git-safe\.ts/);
    }
  }
});

test("good: git-safe.ts may call git, and other programs are not git", async () => {
  const code = GIT_BAD.spawnSync;
  assert.deepEqual(await findings("guild/git-door", "guild/src/sandbox/git-safe.ts", code), []);
  const other = `export const r = exec("gitk", []);\nexport const s = exec("ls", ["git"]);\nexport const t = boxedCommand(["npm", "git"], [], "/", {});\ndeclare function exec(...a: unknown[]): unknown;\ndeclare function boxedCommand(...a: unknown[]): unknown;\n`;
  assert.deepEqual(await findings("guild/git-door", PLAIN, other), []);
  assert.deepEqual(await findings("guild/git-door", PLAIN, `export const git = ["status"];\n`), []);
  const regex = `export const a = /git/.exec("git");\nexport const b = new RegExp("gh").exec("gh");\nexport const c = other.exec("git");\ndeclare const other: { exec(s: string): string };\n`;
  assert.deepEqual(await findings("guild/git-door", PLAIN, regex), []);
  assert.deepEqual(await findings("guild/gh-door", PLAIN, regex), []);
});

test("bad: gh called outside the delivery modules fails lint, naming them", async () => {
  for (const [name, code] of Object.entries(GH_BAD)) {
    for (const path of [PLAIN, "guild/src/runner/index.ts", "adapters/agy/install.ts"]) {
      const found = await findings("guild/gh-door", path, code);
      assert.equal(found.length, 1, `${path}: ${name}: ${JSON.stringify(found)}`);
      assert.match(found[0], /guild\/src\/delivery/);
    }
  }
});

test("good: the delivery modules may call gh, and other programs are not gh", async () => {
  for (const path of ["guild/src/delivery/index.ts", "guild/src/delivery/evidence.ts"]) {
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
      assert.match(found[0], /guild\/src\/runner\/steps\*\.ts/);
    }
  }
});

test("good: the exec and Box modules may start processes, and type-only imports are fine anywhere", async () => {
  for (const path of ["guild/src/runner/steps.ts", "guild/src/sandbox/git-safe.ts"]) {
    assert.deepEqual(await findings("guild/process-door", path, PROCESS_BAD["named import"]), [], path);
    assert.deepEqual(await findings("guild/process-door", path, PROCESS_BAD["dynamic import"]), [], path);
  }
  const types = `import type { ChildProcess } from "node:child_process";\nimport { type SpawnOptions } from "node:child_process";\nexport type T = [ChildProcess, SpawnOptions];\n`;
  assert.deepEqual(await findings("guild/process-door", PLAIN, types), []);
});

/** The Home file at `path`, as source. */
function source(path: string): string {
  return readFileSync(join(HOME, path), "utf8");
}

const linter = new Linter();
/** The messages of rule `id` on the real file at `path`, with the rule on (the config's ignores do not apply). */
function realFindings(id: string, path: string): string[] {
  const rule = id.replace("guild/", "");
  const config = [{ files: ["**/*.ts"], plugins: { guild: { rules: doorRules } }, languageOptions: { parser: tseslint.parser }, rules: { [id]: "error" as const } }];
  return linter.verify(source(path), config as never, { filename: path }).filter((m) => m.ruleId === id).map((m) => `${rule}: ${m.message}`);
}

/** The files a door entry names: itself, or every file a `*` pattern matches in its folder. */
function expand(entry: string): string[] {
  if (!entry.includes("*")) return [entry];
  const dir = dirname(entry);
  const pattern = new RegExp(`^${entry.slice(dir.length + 1).replace(/\./g, "\\.").replace(/\*/g, ".*")}$`);
  return readdirSync(join(HOME, dir)).filter((name) => pattern.test(name)).map((name) => `${dir}/${name}`);
}

test("the allowed lists only shrink: each entry still reports under its rule, and the cap equals the list length", () => {
  for (const door of Object.values(DOORS)) {
    assert.equal(door.cap, door.allowed.length, `${door.id}: cap ${door.cap} but ${door.allowed.length} allowed files. Removing an entry lowers the cap; a new entry is refused: route the code through the door.`);
    for (const file of door.allowed) {
      assert.ok(realFindings(door.id, file).length > 0, `${door.id}: ${file} no longer breaks the rule: remove it from the allowed list in eslint-doors.js and lower the cap.`);
    }
  }
});

test("each door still does the thing its rule guards: the rule reports on a door file", () => {
  for (const door of Object.values(DOORS)) {
    for (const entry of door.doors) {
      const files = expand(entry);
      assert.ok(files.length > 0, `${door.id}: ${entry} matches no file`);
      assert.ok(files.some((file) => realFindings(door.id, file).length > 0), `${door.id}: no file of ${entry} breaks the rule, so it is not a door: remove it from the doors in eslint-doors.js.`);
    }
  }
});
