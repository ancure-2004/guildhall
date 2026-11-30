/**
 * The seam rule (spec, Testing Decisions): a test in guild/test drives `guild`
 * only through harness.ts, so it may not import guild/src or adapters/ itself;
 * harness.ts and fixtures/ may. Bad and good examples, run through the Home's
 * real eslint config (eslint.config.js), as every Check needs.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { ESLint } from "eslint";

const HOME = join(import.meta.dirname, "..");
const eslint = new ESLint({ cwd: HOME });

/** The seam findings eslint gives `code` if it were the file at `path` (relative to the Home). */
async function seamFindings(path: string, code: string): Promise<string[]> {
  const results = await eslint.lintText(code, { filePath: join(HOME, path) });
  return results.flatMap((r) => r.messages).filter((m) => m.ruleId === "no-restricted-imports").map((m) => m.message);
}

test("bad: a test importing guild/src or adapters/ directly fails lint, pointing at harness.ts", async () => {
  for (const from of ["../src/cli.ts", "../../guild/src/gate/gate.ts", "../../adapters/agy/install.ts", "../src"]) {
    const findings = await seamFindings("guild/test/cli/cli.test.ts", `import { x } from "${from}";\nexport { x };\n`);
    assert.equal(findings.length, 1, from);
    assert.match(findings[0], /harness\.ts/);
  }
  const reexport = await seamFindings("guild/test/cli/cli.test.ts", `export * from "../src/roles.ts";\n`);
  assert.equal(reexport.length, 1, "a re-export is an import too");
});

test("good: a test importing from ./harness.ts or node: passes", async () => {
  const code = `import { join } from "node:path";\nimport { runGuild } from "./harness.ts";\nexport { join, runGuild };\n`;
  assert.deepEqual(await seamFindings("guild/test/cli/cli.test.ts", code), []);
});

test("harness.ts and fixtures/ are the seam's own side and may import guild/src", async () => {
  const code = `import { HOME_ROOT } from "../src/home-root.ts";\nexport { HOME_ROOT };\n`;
  assert.deepEqual(await seamFindings("guild/test/harness.ts", code), []);
  const fixture = `import { HOME_ROOT } from "../../src/home-root.ts";\nexport { HOME_ROOT };\n`;
  assert.deepEqual(await seamFindings("guild/test/fixtures/stub-adapter.ts", fixture), []);
});
