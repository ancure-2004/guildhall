/**
 * Seam test for step0-runner-baseline.2 (#186):
 * `pollCiWatch` runs whenever a worker slot frees up inside `runPool`,
 * so a Ready PR whose CI fails is picked up before remaining queued Tickets drain.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startGuild, tempDir, test } from "../harness.ts";
import { withDelivery } from "../delivery-setup.ts";
import {
  outcomes,
  passingChange,
  queue,
  runner,
  setup,
  workerChanges,
  type Run,
} from "../runner-setup.ts";

/** Poll `fn` until it returns truthy or 45s elapses. */
async function waitFor(fn: () => boolean, label: string): Promise<void> {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

/**
 * Wrap stub `gh` so the first `pr view --json statusCheckRollup` reports `IN_PROGRESS`
 * (outer watch poll sees 0 failures), and subsequent calls report `FAILURE` on `guild/H-01`.
 */
function wrapGhCiFailOnSecondPoll(t: Run): void {
  const dir = tempDir("gh-slot-poll-");
  const countFile = join(dir, "count");
  writeFileSync(countFile, "0");
  const realGh = t.env.PATH?.split(":")[0] ? join(t.env.PATH.split(":")[0], "gh") : "gh";
  const wrapper = join(dir, "gh");
  writeFileSync(
    wrapper,
    `#!/usr/bin/env bash
if [ "$1" = "pr" ] && [ "$2" = "view" ] && [[ "$*" == *"statusCheckRollup"* ]]; then
  n="$(cat "${countFile}")"
  n=$((n + 1))
  echo "$n" > "${countFile}"
  if [ "$n" -eq 1 ]; then
    echo '{"headRefOid":"sha-fail-1","headRefName":"feat/add-a-constant-h-01","statusCheckRollup":[{"name":"test","status":"IN_PROGRESS"}]}'
  else
    echo '{"headRefOid":"sha-fail-1","headRefName":"feat/add-a-constant-h-01","statusCheckRollup":[{"name":"test","status":"COMPLETED","conclusion":"FAILURE","detailsUrl":"https://github.com/o/r/actions/runs/101/job/1"}]}'
  fi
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
  t.env.PATH = `${dir}:${t.env.PATH ?? ""}`;
}

function readCiWatchState(t: Run): Record<string, { fixCount: number }> {
  const file = join(t.state, "ci-watch.json");
  if (!existsSync(file)) return {};
  return JSON.parse(readFileSync(file, "utf8")) as Record<string, { fixCount: number }>;
}

test("pollCiWatch runs when a worker slot frees up and dispatches CI-fix before remaining queued Tickets drain", async () => {
  const t = setup();
  const { bare } = withDelivery(t);
  const cfgPath = join(tempDir("guild-cfg-slot-"), "guild.config.json");
  writeFileSync(cfgPath, JSON.stringify({ workers: 1, watch: { intervalSeconds: 60, maxCiFixes: 2 } }, null, 2) + "\n");
  t.env.GUILD_CONFIG = cfgPath;

  await queue(t, "H-01");
  workerChanges(t, passingChange, "H-01");
  const first = await runner(t);
  assert.equal(first.code, 0, first.stderr);

  await queue(t, "H-02");
  workerChanges(t, { "src/b.ts": "export const b = 2;\n" }, "H-02");
  await queue(t, "H-03");
  workerChanges(t, { "src/c.ts": "export const c = 3;\n" }, "H-03");
  workerChanges(t, { "src/fix.ts": "export const fixed = true;\n" }, "H-01");

  wrapGhCiFailOnSecondPoll(t);
  const watch = startGuild(["run", "--watch", "--interval", "60"], { env: t.env });
  try {
    await waitFor(
      () => outcomes(t).some((o) => o.ticket === "H-03" && o.state === "ready"),
      "H-03 to finish",
    );

    const all = outcomes(t);
    const h01ReadyIndices = all
      .map((o, idx) => (o.ticket === "H-01" && o.state === "ready" ? idx : -1))
      .filter((idx) => idx >= 0);
    const h03ReadyIndex = all.findIndex((o) => o.ticket === "H-03" && o.state === "ready");

    assert.equal(
      Object.values(readCiWatchState(t)).some((e) => e.fixCount === 1),
      true,
      "expected H-01 CI-fix to run before queue drained",
    );
    assert.equal(t.fixture.git("-C", bare, "show", "feat/add-a-constant-h-01:src/fix.ts"), "export const fixed = true;");
    assert.ok(h01ReadyIndices.length >= 2, "expected a second ready outcome for H-01 after CI-fix");
    assert.ok(
      h01ReadyIndices[1] < h03ReadyIndex,
      `expected H-01 CI-fix (index ${h01ReadyIndices[1]}) to finish before H-03 (index ${h03ReadyIndex})`,
    );

    watch.child.kill("SIGINT");
    await watch.result;
  } finally {
    watch.child.kill("SIGKILL");
  }
});
