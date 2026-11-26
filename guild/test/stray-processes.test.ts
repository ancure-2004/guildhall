import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { alive, runSync, tempDir, test, until } from "./harness.ts";

const FIXTURE = join(import.meta.dirname, "fixtures/stray-processes-fixture.ts");
const NAMES = ["fail", "hang", "pass"];

function pidOf(file: string): number | undefined {
  return existsSync(file) ? Number(readFileSync(file, "utf8")) : undefined;
}

test("a stub Worker and its process group are gone after the test fails, hangs or passes", async () => {
  const dir = tempDir("stray-");
  const pidFiles = NAMES.flatMap((name) => ["child", "grandchild"].map((kind) => join(dir, `${name}.${kind}.pid`)));
  try {
    const r = runSync(process.execPath, ["--test", "--test-isolation=none", "--test-reporter=tap", FIXTURE], {
      env: { ...process.env, STRAY_FIXTURE_DIR: dir, HARNESS_TEST_TIMEOUT_MS: "1500" },
      encoding: "utf8",
      timeout: 60_000,
    });
    const out = `${r.stdout}${r.stderr}`;
    assert.notEqual(r.status, 0, out);
    assert.match(out, /^not ok \d+ - fails on purpose/m, out);
    assert.match(out, /^not ok \d+ - hangs/m, out);
    assert.match(out, /test timed out after 1500ms/, out);
    assert.match(out, /^ok \d+ - passes/m, "the run went on after the failing and hanging tests");

    for (const file of pidFiles) {
      const pid = pidOf(file);
      assert.notEqual(pid, undefined, `${file} was written`);
      assert.ok(await until(() => !alive(pid as number), 5_000), `pid ${pid} (${file}) is gone`);
    }
  } finally {
    for (const file of pidFiles) {
      const pid = pidOf(file);
      if (pid === undefined) continue;
      for (const target of [-pid, pid]) {
        try {
          process.kill(target, "SIGKILL");
        } catch {
          continue;
        }
      }
    }
  }
});
