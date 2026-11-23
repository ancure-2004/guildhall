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

/** The one-writer findings eslint gives `code` if it were the file at `path` (relative to the Home). */
async function writerFindings(path: string, code: string): Promise<string[]> {
  const results = await eslint.lintText(code, { filePath: join(HOME, path) });
  return results.flatMap((r) => r.messages).filter((m) => m.ruleId === "no-restricted-imports").map((m) => m.message);
}

const OWNERS = ["guild/src/gate.ts", "guild/src/hook/lint-notes.ts", "guild/src/hook/index.ts", "adapters/install-log.ts"];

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
      assert.match(findings[0], /guild\/src\/gate\.ts/);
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
