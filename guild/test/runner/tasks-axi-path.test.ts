/**
 * Seam test for step0-runner-baseline.4 (#188):
 * Verifies that when `tasks-axi` is installed on host `PATH` (including as a symlink
 * into a sibling `lib` directory under `$HOME`), the Worker/Gate environment preserves
 * its directory on `PATH` and can execute it inside the Box.
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { tempDir, test } from "../harness.ts";
import { outcomes, passingChange, queue, runner, setup, workerChanges } from "../runner-setup.ts";

test("Worker and Gate environment resolves symlinked tasks-axi from host PATH under HOME", async () => {
  const t = setup();
  const fakeHome = tempDir("fake-home-tasks-axi-");
  const binDir = join(fakeHome, ".npm-global", "bin");
  const targetDir = join(fakeHome, ".npm-global", "lib", "node_modules", "tasks-axi", "dist", "bin");
  mkdirSync(binDir, { recursive: true });
  mkdirSync(targetDir, { recursive: true });
  const targetFile = join(targetDir, "tasks-axi.sh");
  writeFileSync(targetFile, "#!/bin/sh\necho tasks-axi-ok\n");
  chmodSync(targetFile, 0o755);
  symlinkSync("../lib/node_modules/tasks-axi/dist/bin/tasks-axi.sh", join(binDir, "tasks-axi"));

  t.env.HOME = fakeHome;
  t.env.PATH = `${binDir}${delimiter}${t.env.PATH ?? ""}`;

  await queue(t, "H-02", "builder", { seamTests: ['test "$(tasks-axi)" = "tasks-axi-ok"'] });
  workerChanges(t, passingChange, "H-02");

  const run = await runner(t);
  assert.equal(run.code, 0, run.stderr);
  const outcome = outcomes(t).find((o) => o.ticket === "H-02");
  assert.ok(outcome, "expected an outcome for H-02");
  assert.notEqual(outcome.state, "blocked", `expected Gate seam test to execute tasks-axi: ${typeof outcome.reason === "string" ? outcome.reason : ""}`);
});
