/**
 * The comment rule (ADR 0006): the only comment is a doc comment directly above
 * the code it explains, and inline lint config is off. Bad and good examples run
 * through the Home's real eslint config; paths must be real files.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { ESLint } from "eslint";

const HOME = join(import.meta.dirname, "..");
const eslint = new ESLint({ cwd: HOME });
const RULE = "guild/doc-comments-only";

/** The comment findings eslint gives `code` as guild/src/cli.ts. */
async function commentFindings(code: string): Promise<string[]> {
  const results = await eslint.lintText(code, { filePath: join(HOME, "guild/src/cli.ts") });
  return results.flatMap((r) => r.messages).filter((m) => m.ruleId === RULE).map((m) => m.message);
}

test("bad: line comments, trailing comments, plain block comments and floating doc comments are reported", async () => {
  const bad = [
    `// loop over the files\nexport const a = 1;\n`,
    `export const a = 1; // the answer\n`,
    `/* plain block */\nexport const a = 1;\n`,
    `/** floating */\n\nexport const a = 1;\n`,
    `export const a = 1;\n/** nothing below */\n`,
  ];
  for (const code of bad) {
    const findings = await commentFindings(code);
    assert.equal(findings.length, 1, code);
    assert.match(findings[0], /doc comment/);
    assert.match(findings[0], /ADR 0006/);
  }
});

test("good: a doc comment directly above a declaration or a property", async () => {
  const good = [
    `/** The answer; see docs/adr/0006-rules-live-at-the-strongest-layer.md. */\nexport const a = 1;\n`,
    `/**\n * Two lines\n * of doc.\n */\nexport function f(): number {\n  return 1;\n}\n`,
    `export type T = {\n  /** Shown in help. */\n  usage: string;\n};\n`,
  ];
  for (const code of good) assert.deepEqual(await commentFindings(code), [], code);
});

test("a disable comment does nothing: exceptions live in eslint.config.js", async () => {
  const code = `/** x */\n// eslint-disable-next-line no-restricted-imports\nimport { writeFileSync } from "node:fs";\nexport { writeFileSync };\n`;
  const results = await eslint.lintText(code, { filePath: join(HOME, "guild/src/cli.ts") });
  const rules = results.flatMap((r) => r.messages).map((m) => m.ruleId);
  assert.ok(rules.includes("no-restricted-imports"), "the restricted import is still reported");
});

test("edge cases: above a closing brace or another comment is reported; a shebang is fine; .js files are checked", async () => {
  const aboveBrace = `export function f(): number {\n  return 1;\n  /** stale */\n}\n`;
  assert.equal((await commentFindings(aboveBrace)).length, 1, "a doc comment above a closing brace explains no code");
  const aboveComment = `/** first */\n/** second */\nexport const a = 1;\n`;
  assert.equal((await commentFindings(aboveComment)).length, 1, "only the doc comment touching the code counts");
  const results = await eslint.lintText(`#!/usr/bin/env node\n/** Run guild. */\nexport const a = 1;\n`, {
    filePath: join(HOME, "guild/bin/guild.ts"),
  });
  assert.deepEqual(results.flatMap((r) => r.messages).filter((m) => m.ruleId === RULE), []);
  const js = await eslint.lintText(`// narration\nexport const a = 1;\n`, { filePath: join(HOME, "eslint.config.js") });
  assert.equal(js.flatMap((r) => r.messages).filter((m) => m.ruleId === RULE).length, 1);
});
