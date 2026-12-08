/** Regression test: compiled `dist/` resolves adapters under `dist/adapters/*.js`, not `adapters/*.js`. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { runSync, test } from "../harness.ts";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");

test("compiled dist/ resolves worker and cloud-worker adapters under dist/adapters/", () => {
  const build = runSync("npm", ["run", "build"], { cwd: REPO_ROOT, encoding: "utf8" });
  assert.equal(build.status, 0, build.stderr);
  assert.ok(existsSync(join(REPO_ROOT, "dist/adapters/agy/worker.js")), "dist/adapters/agy/worker.js missing");
  assert.ok(existsSync(join(REPO_ROOT, "dist/adapters/agy/cloud-worker.js")), "dist/adapters/agy/cloud-worker.js missing");
  const check = runSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import { resolveAdapterScript } from "./dist/guild/src/config/home-root.js";
       import { cloudAdapter } from "./dist/guild/src/runner/cloud.js";
       console.log(resolveAdapterScript("agy/worker", "/tmp/dist/guild/src/runner/index.js"));
       console.log(cloudAdapter());`,
    ],
    { cwd: REPO_ROOT, encoding: "utf8" },
  );
  assert.equal(check.status, 0, check.stderr);
  const [workerPath, cloudPath] = check.stdout.trim().split("\n");
  assert.ok(workerPath.endsWith("/dist/adapters/agy/worker.js"), workerPath);
  assert.ok(cloudPath.endsWith("/dist/adapters/agy/cloud-worker.js"), cloudPath);
});
