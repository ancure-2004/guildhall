import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { alive, runSync, tempDir, test, until } from "../harness.ts";

const RUN_FIXTURE = join(import.meta.dirname, "../fixtures/stray-run-fixture.ts");

const FIXTURE = join(import.meta.dirname, "../fixtures/stray-processes-fixture.ts");
const NAMES = ["fail", "hang", "pass"];
/** The fixture's own time limit for its hung test: well under the 60 s limit of this test, so the fixture ends first. */
const INNER_LIMIT_MS = 1500;

function pidOf(file: string): number | undefined {
  return existsSync(file) ? Number(readFileSync(file, "utf8")) : undefined;
}

test("a stub Worker and its process group are gone after the test fails, hangs or passes", async () => {
  if (process.platform !== "linux") return;
  const dir = tempDir("stray-");
  const pidFiles = NAMES.flatMap((name) => ["child", "grandchild"].map((kind) => join(dir, `${name}.${kind}.pid`)));
  try {
    const r = runSync(process.execPath, ["--test", "--test-isolation=none", "--test-reporter=tap", FIXTURE], {
      env: { ...process.env, STRAY_FIXTURE_DIR: dir, HARNESS_TEST_TIMEOUT_MS: String(INNER_LIMIT_MS) },
      encoding: "utf8",
      timeout: 30_000,
    });
    const out = `${r.stdout}${r.stderr}`;
    assert.notEqual(r.status, 0, out);
    assert.match(out, /^not ok \d+ - fails on purpose/m, out);
    assert.match(out, /^not ok \d+ - hangs/m, out);
    assert.match(out, new RegExp(`test timed out after ${INNER_LIMIT_MS}ms`), out);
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

test("running stray fixtures without STRAY_FIXTURE_DIR fails fast and writes no pid files in cwd", () => {
  for (const fixtureName of ["stray-processes-fixture.ts", "stray-run-fixture.ts"]) {
    const cwd = tempDir("stray-no-env-");
    const env = { ...process.env };
    delete env.STRAY_FIXTURE_DIR;
    const r = runSync(process.execPath, [join(import.meta.dirname, "../fixtures", fixtureName)], {
      cwd,
      env,
      encoding: "utf8",
      timeout: 5_000,
    });
    assert.notEqual(r.status, 0, `${fixtureName} exits non-zero without STRAY_FIXTURE_DIR`);
    const pids = readdirSync(cwd).filter((f) => f.endsWith(".pid"));
    assert.deepEqual(pids, [], `${fixtureName} leaves no *.pid files in cwd`);
  }
});

test("guild run's Runner and its stub Worker, with the Worker's process group, are gone after the test fails or hangs", async () => {
  if (process.platform !== "linux") return;
  const dir = tempDir("stray-run-");
  const names = ["run-fail", "run-hang"];
  const pidFiles = names.flatMap((name) => ["runner", "worker"].map((kind) => join(dir, `${name}.${kind}.pid`)));
  try {
    const r = runSync(process.execPath, ["--test", "--test-isolation=none", "--test-reporter=tap", RUN_FIXTURE], {
      env: { ...process.env, STRAY_FIXTURE_DIR: dir, HARNESS_TEST_TIMEOUT_MS: "15000" },
      encoding: "utf8",
      timeout: 50_000,
    });
    const out = `${r.stdout}${r.stderr}`;
    assert.match(out, /^not ok \d+ - guild run fails on purpose/m, out);
    assert.match(out, /^not ok \d+ - guild run hangs/m, out);
    assert.match(out, /test timed out after 15000ms/, out);
    for (const file of pidFiles) {
      assert.ok(existsSync(file), `${file} was written`);
      const pid = pidOf(file) as number;
      assert.ok(await until(() => !alive(pid), 5_000), `pid ${pid} (${file}) is gone`);
      assert.ok(await until(() => !alive(-pid), 5_000), `the process group of pid ${pid} (${file}) is gone`);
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
