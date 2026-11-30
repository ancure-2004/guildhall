/** What the Reviewer is handed to judge its own stop and to format its output (day-4 ticket 18), through `guild run` and the stub Reviewer. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test, tempDir } from "../harness.ts";
import { queue, runner, setup, workerChanges, passingChange } from "../runner-setup.ts";

async function reviewed(): Promise<string> {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  const envDir = tempDir("guild-envs-");
  t.env.STUB_ENV_DIR = envDir;
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  return envDir;
}

test("the Reviewer's folder holds a baseline of the files the Builder changed, by content hash, so its own changes can be told apart", async () => {
  const envDir = await reviewed();
  const baseline = JSON.parse(readFileSync(join(envDir, "H-02.review-1.baseline.json"), "utf8")) as Record<string, string>;
  assert.deepEqual(baseline, { "src/new.ts": createHash("sha256").update("export const n = 2;\n").digest("hex") });
});

test("the Reviewer's folder holds the output template: every heading of the fixed format, to fill and end with", async () => {
  const envDir = await reviewed();
  const template = readFileSync(join(envDir, "H-02.review-1.template.md"), "utf8");
  const lines = template.split("\n");
  for (const heading of ["MUST-FIX", "SUGGESTIONS", "MERGE DANGER", "CHECK IDEAS"]) assert.ok(lines.includes(heading), heading);
  for (const key of ["door:", "blast radius:", "could break:", "safe because:"]) assert.ok(lines.some((l) => l.startsWith(key)), key);
  assert.doesNotMatch(template, /```/, "no code block to copy into");
});
