/**
 * Heavy test naming guard: `package.json` (`test:quick:files`) and `./verify` exclude
 * `runner*` and `rail-*` so nested-sandbox tests are not run inside the Gate's box.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const HOME = join(import.meta.dirname, "..");

/** Test filenames in `dir` that do not start with `prefix`. */
function misnamed(dir: string, prefix: string): string[] {
  return readdirSync(join(HOME, dir))
    .filter((name) => name.endsWith(".test.ts") && !name.startsWith(prefix))
    .sort();
}

test("every test file in guild/test/runner/ starts with runner", () => {
  const bad = misnamed("guild/test/runner", "runner");
  assert.deepEqual(
    bad,
    [],
    `test:quick:files and ./verify exclude runner* so nested-sandbox Runner tests are not run inside the Gate's box; rename: ${bad.join(", ")}`,
  );
});

test("every test file in guild/test/rails/ starts with rail-", () => {
  const bad = misnamed("guild/test/rails", "rail-");
  assert.deepEqual(
    bad,
    [],
    `test:quick:files and ./verify exclude rail-* so nested-sandbox Rail tests are not run inside the Gate's box; rename: ${bad.join(", ")}`,
  );
});
