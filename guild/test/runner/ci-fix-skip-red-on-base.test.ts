/**
 * Seam test for step0-runner-baseline.1 (#185):
 * CI-fix runs skip `red-on-base` because the Runner checks out the PR branch
 * (where the feature and seam test already pass), while normal runs still enforce it.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startGuild, tempDir, test } from "../harness.ts";
import { prCreates, withDelivery } from "../delivery-setup.ts";
import {
  outcomes,
  queue,
  runner,
  setup,
  workerChanges,
  type Run,
} from "../runner-setup.ts";

/** Poll `fn` until it returns a truthy value or `timeoutMs` elapses. */
async function waitFor<T>(fn: () => T | undefined | false, timeoutMs = 20_000, label = "condition"): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

/** Wrap stub `gh` so `pr view --json statusCheckRollup,...` and `run view --log-failed` return a CI failure on guild/H-01. */
function wrapGhCiFix(t: Run): void {
  const binDir = tempDir("gh-cifix-red-wrap-");
  const realGh = t.env.PATH?.split(":")[0] ? join(t.env.PATH.split(":")[0], "gh") : "gh";
  const wrapper = join(binDir, "gh");
  writeFileSync(
    wrapper,
    `#!/usr/bin/env bash
if [ "$1" = "pr" ] && [ "$2" = "view" ] && [[ "$*" == *"statusCheckRollup"* ]]; then
  echo '{"headRefOid":"sha-fail-1","headRefName":"guild/H-01","statusCheckRollup":[{"name":"test","status":"COMPLETED","conclusion":"FAILURE","detailsUrl":"https://github.com/o/r/actions/runs/101/job/1"}]}'
  exit 0
fi
if [ "$1" = "run" ] && [ "$2" = "view" ] && [[ "$*" == *"--log-failed"* ]]; then
  echo "FAIL: expected 1 to equal 2 in src/fix.ts"
  exit 0
fi
exec "${realGh}" "$@"
`,
    { mode: 0o755 },
  );
  t.env.PATH = `${binDir}:${t.env.PATH ?? ""}`;
}

function reasonOf(o: { reason?: unknown }): string {
  return typeof o.reason === "string" ? o.reason : "";
}

function readCiWatchState(t: Run): Record<string, { fixCount: number; lastHandledFailSha?: string }> {
  const file = join(t.state, "ci-watch.json");
  if (!existsSync(file)) return {};
  return JSON.parse(readFileSync(file, "utf8")) as Record<string, { fixCount: number; lastHandledFailSha?: string }>;
}

test("CI-fix run skips red-on-base when the seam test already passes on the PR branch", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  await queue(t, "H-01", "builder", { redOnBase: true, seamTests: ["node test/seam.test.mjs"] });
  workerChanges(
    t,
    {
      "src/feature.mjs": "export const ok = true;\n",
      "test/seam.test.mjs": 'import assert from "node:assert/strict";\nimport { ok } from "../src/feature.mjs";\nassert.equal(ok, true);\n',
    },
    "H-01",
  );
  const first = await runner(t);
  assert.equal(first.code, 0, first.stderr);
  assert.equal(prCreates(log).length, 1);

  workerChanges(t, { "src/fix.ts": "export const fixed = true;\n" }, "H-01");
  wrapGhCiFix(t);
  const watch = startGuild(["run", "--watch", "--interval", "1"], { env: t.env });
  try {
    await waitFor(
      () => {
        const blocked = outcomes(t).find((o) => o.ticket === "H-01" && o.state === "blocked");
        if (blocked) {
          throw new Error(`CI-fix attempt unexpectedly blocked: ${reasonOf(blocked)}`);
        }
        return Object.values(readCiWatchState(t)).some((e) => e.fixCount === 1);
      },
      20_000,
      "fixCount to become 1",
    );

    assert.equal(prCreates(log).length, 1, "must not open a duplicate PR");
    assert.equal(t.fixture.git("-C", bare, "show", "guild/H-01:src/fix.ts"), "export const fixed = true;");
    const redBlocked = outcomes(t).find((o) => o.ticket === "H-01" && /passes on the old code/.test(reasonOf(o)));
    assert.equal(redBlocked, undefined, "CI-fix run must not fail with 'passes on the old code'");

    watch.child.kill("SIGINT");
    await watch.result;
  } finally {
    watch.child.kill("SIGKILL");
  }
});

test("Normal non-CI-fix run still enforces red-on-base", async () => {
  const t = setup();
  await queue(t, "H-02", "builder", { redOnBase: true, seamTests: ["node test/always-pass.test.mjs"] });
  workerChanges(
    t,
    {
      "src/b.ts": "export const b = 2;\n",
      "test/always-pass.test.mjs": "process.exit(0);\n",
    },
    "H-02",
  );
  const run = await runner(t);
  assert.equal(run.code, 0, run.stderr);
  const outcome = outcomes(t).find((o) => o.ticket === "H-02");
  assert.ok(outcome, "expected an outcome for H-02");
  assert.equal(outcome.state, "blocked");
  assert.match(reasonOf(outcome), /passes on the old code/);
});
