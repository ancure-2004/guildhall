/**
 * The one-writer rule (ADR 0006): every durable file has one owning module, so
 * node:fs write functions are allowed only in those owners. Bad and good
 * examples, run through the Home's real eslint config (eslint.config.js); paths
 * must be real files, since typed lint cannot parse one that does not exist.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { ESLint } from "eslint";

const HOME = join(import.meta.dirname, "..");
const eslint = new ESLint({ cwd: HOME });

/** The one-writer findings eslint gives `code` if it were the file at `path` (relative to the Home), from the import and syntax rules. */
async function writerFindings(path: string, code: string): Promise<string[]> {
  const results = await eslint.lintText(code, { filePath: join(HOME, path) });
  return results
    .flatMap((r) => r.messages)
    .filter((m) => m.ruleId === "no-restricted-imports" || m.ruleId === "no-restricted-syntax")
    .map((m) => m.message);
}

const OWNERS = ["guild/src/gate/gate.ts", "guild/src/hook/lint-notes.ts", "guild/src/hook/index.ts", "guild/src/config/turn-budget.ts", "adapters/install-log.ts"];

test("bad: guild/src or adapters/ writing a file itself fails lint, naming the owners", async () => {
  const writes = [
    `import { writeFileSync } from "node:fs";\nexport { writeFileSync };\n`,
    `import { appendFileSync } from "fs";\nexport { appendFileSync };\n`,
    `import { rename } from "node:fs/promises";\nexport { rename };\n`,
    `import * as fs from "node:fs";\nexport { fs };\n`,
  ];
  for (const path of ["guild/src/cli.ts", "guild/src/commands/today.ts", "adapters/agy/install.ts"]) {
    for (const code of writes) {
      const findings = await writerFindings(path, code);
      assert.equal(findings.length, 1, `${path}: ${code}`);
      assert.match(findings[0], /guild\/src\/gate\/gate\.ts/);
      assert.match(findings[0], /ADR 0006/);
    }
  }
});

test("good: reading files and making folders is fine anywhere", async () => {
  const code = `import { readFileSync, readdirSync, existsSync, mkdirSync } from "node:fs";\nexport { readFileSync, readdirSync, existsSync, mkdirSync };\n`;
  assert.deepEqual(await writerFindings("guild/src/cli.ts", code), []);
});

test("the owners may write", async () => {
  const code = `import { writeFileSync, appendFileSync, renameSync, rmSync, symlinkSync } from "node:fs";\nexport { writeFileSync, appendFileSync, renameSync, rmSync, symlinkSync };\n`;
  for (const owner of OWNERS) assert.deepEqual(await writerFindings(owner, code), [], owner);
});

/** Each way around the named-import rule, one finding each: a default import, the `promises` object, fd-based writes, and a dynamic import. */
const BYPASSES: Record<string, string> = {
  "default import": `import fs from "node:fs";\nexport { fs };\n`,
  "default import of fs/promises": `import fsp from "fs/promises";\nexport { fsp };\n`,
  "promises object": `import { promises } from "node:fs";\nexport { promises };\n`,
  "open": `import { open } from "node:fs";\nexport { open };\n`,
  "openSync": `import { openSync } from "node:fs";\nexport { openSync };\n`,
  "write": `import { write } from "node:fs";\nexport { write };\n`,
  "writeSync": `import { writeSync } from "node:fs";\nexport { writeSync };\n`,
  "writev": `import { writev } from "node:fs";\nexport { writev };\n`,
  "writevSync": `import { writevSync } from "node:fs";\nexport { writevSync };\n`,
  "dynamic import": `export async function load() {\n  return import("node:fs");\n}\n`,
  "dynamic import of fs/promises": `export async function load() {\n  return import("fs/promises");\n}\n`,
};

test("bad: every other way to reach a write fails lint once, naming gate/gate.ts and ADR 0006", async () => {
  for (const path of ["guild/src/cli.ts", "adapters/agy/install.ts"]) {
    for (const [name, code] of Object.entries(BYPASSES)) {
      const findings = await writerFindings(path, code);
      assert.equal(findings.length, 1, `${path}: ${name}: ${JSON.stringify(findings)}`);
      assert.match(findings[0], /guild\/src\/gate\/gate\.ts/, `${path}: ${name}`);
      assert.match(findings[0], /ADR 0006/, `${path}: ${name}`);
    }
  }
});

test("the owners may use a default import and a dynamic import", async () => {
  const code = `import fs from "node:fs";\nexport async function load() {\n  return [fs, await import("node:fs")];\n}\n`;
  for (const owner of OWNERS) assert.deepEqual(await writerFindings(owner, code), [], owner);
});
