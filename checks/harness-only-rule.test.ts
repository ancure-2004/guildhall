/**
 * The harness-only rule (ADR 0006, day-4 ticket 02): a test in guild/test declares its tests and starts its
 * processes through harness.ts (test, startProcess, runSync), so the time limit and the stray-process sweep
 * always apply. It may not import node:test's test or node:child_process itself. processes.ts and harness.ts
 * are where those are wrapped, and fixtures/ are the seam's own side. Bad and good examples, run through the
 * Home's real eslint config.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { ESLint } from "eslint";

const HOME = join(import.meta.dirname, "..");
const eslint = new ESLint({ cwd: HOME });

/** The no-restricted-imports messages eslint gives `code` if it were the file at `path` (relative to the Home). */
async function restrictedImports(path: string, code: string): Promise<string[]> {
  const results = await eslint.lintText(code, { filePath: join(HOME, path) });
  return results.flatMap((r) => r.messages).filter((m) => m.ruleId === "no-restricted-imports").map((m) => m.message);
}

test("bad: a test importing node:test's test or node:child_process fails lint, naming the harness's test, startProcess and runSync", async () => {
  const cases = [
    `import { test } from "node:test";\nexport { test };\n`,
    `import { spawn } from "node:child_process";\nexport { spawn };\n`,
    `import { spawnSync } from "child_process";\nexport { spawnSync };\n`,
  ];
  for (const code of cases) {
    const findings = await restrictedImports("guild/test/cli/cli.test.ts", code);
    assert.equal(findings.length, 1, code);
    assert.match(findings[0], /harness\.ts/);
    assert.match(findings[0], /\btest\b/);
    assert.match(findings[0], /startProcess/);
    assert.match(findings[0], /runSync/);
  }
});

test("good: a test importing test, startProcess and runSync from ./harness.ts, or other node: modules, passes", async () => {
  const code = `import { test, startProcess, runSync } from "./harness.ts";\nimport { join } from "node:path";\nexport { test, startProcess, runSync, join };\n`;
  assert.deepEqual(await restrictedImports("guild/test/cli/cli.test.ts", code), []);
});

test("processes.ts and harness.ts wrap node:test and node:child_process, so they may import them", async () => {
  const code = `import { spawn } from "node:child_process";\nimport { test as nodeTest } from "node:test";\nexport { spawn, nodeTest };\n`;
  assert.deepEqual(await restrictedImports("guild/test/processes.ts", code), []);
  assert.deepEqual(await restrictedImports("guild/test/harness.ts", code), []);
});
