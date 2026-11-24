/**
 * The file length rule: no code file in the Home is longer than 300 lines, so
 * an agent can read any file whole. Bad and good examples run through the
 * Home's real eslint config.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { ESLint } from "eslint";

const HOME = join(import.meta.dirname, "..");
const eslint = new ESLint({ cwd: HOME });
const RULE = "max-lines";

/** A file of exactly `lines` lines: one exported constant per line. */
function fileOf(lines: number): string {
  return Array.from({ length: lines }, (_, i) => `export const a${i} = ${i};`).join("\n") + "\n";
}

/** The length findings eslint gives `code` at `path` in the Home. */
async function lengthFindings(code: string, path: string): Promise<string[]> {
  const results = await eslint.lintText(code, { filePath: join(HOME, path) });
  return results.flatMap((r) => r.messages).filter((m) => m.ruleId === RULE).map((m) => m.message);
}

test("bad: a source or test file over 300 lines is reported", async () => {
  for (const path of ["guild/src/cli.ts", "guild/test/cli.test.ts", "adapters/agy/install.ts"]) {
    const findings = await lengthFindings(fileOf(301), path);
    assert.equal(findings.length, 1, path);
    assert.match(findings[0], /300/);
  }
});

test("good: a file of exactly 300 lines is fine", async () => {
  assert.deepEqual(await lengthFindings(fileOf(300), "guild/src/cli.ts"), []);
});
