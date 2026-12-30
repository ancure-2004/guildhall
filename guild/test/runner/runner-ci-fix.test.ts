/**
 * Bounded CI-fix cycle Seam tests (watch-and-ci-fix.6).
 * Verifies failing CI triggers a CI-fix on the existing `guild/<ticket>` branch,
 * passes Gate + Reviewer, pushes without duplicate PRs, increments `fixCount`,
 * respects `watch.maxCiFixes`, and transitions to `Blocked` when all Attempts fail.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startGuild, tempDir, test } from "../harness.ts";
import { prCreates, remoteBranches, withDelivery } from "../delivery-setup.ts";
import {
  notified,
  outcomes,
  passingChange,
  queue,
  runner,
  setup,
  today,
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

/** Wrap stub `gh` so `pr view --json statusCheckRollup,...` and `run view --log-failed` are controlled by a mode file. */
function wrapGhCiFix(t: Run, initialMode: string): { setMode: (m: string) => void } {
  const modeFile = join(tempDir("gh-cifix-mode-"), "mode");
  writeFileSync(modeFile, initialMode);
  const binDir = tempDir("gh-cifix-wrap-");
  const realGh = t.env.PATH?.split(":")[0] ? join(t.env.PATH.split(":")[0], "gh") : "gh";
  const wrapper = join(binDir, "gh");
  writeFileSync(
    wrapper,
    `#!/usr/bin/env bash
mode="$(cat "${modeFile}")"
if [ "$1" = "pr" ] && [ "$2" = "view" ] && [[ "$*" == *"statusCheckRollup"* ]]; then
  case "$mode" in
    fail-1)
      echo '{"headRefOid":"sha-fail-1","headRefName":"feat/add-a-constant-h-01","statusCheckRollup":[{"name":"test","status":"COMPLETED","conclusion":"FAILURE","detailsUrl":"https://github.com/o/r/actions/runs/101/job/1"}]}'
      exit 0
      ;;
    green-2)
      echo '{"headRefOid":"sha-green-2","headRefName":"feat/add-a-constant-h-01","statusCheckRollup":[{"name":"test","status":"COMPLETED","conclusion":"SUCCESS"}]}'
      exit 0
      ;;
    fail-2)
      echo '{"headRefOid":"sha-fail-2","headRefName":"feat/add-a-constant-h-01","statusCheckRollup":[{"name":"test","status":"COMPLETED","conclusion":"FAILURE","detailsUrl":"https://github.com/o/r/actions/runs/102/job/1"}]}'
      exit 0
      ;;
  esac
fi
if [ "$1" = "run" ] && [ "$2" = "view" ] && [[ "$*" == *"--log-failed"* ]]; then
  echo "FAIL: expected 1 to equal 2 in src/new.ts"
  exit 0
fi
exec "${realGh}" "$@"
`,
    { mode: 0o755 },
  );
  t.env.PATH = `${binDir}:${t.env.PATH ?? ""}`;
  return { setMode: (m: string) => writeFileSync(modeFile, m) };
}

function readCiWatchState(t: Run): Record<string, { fixCount: number; lastHandledFailSha?: string; notifiedGreenSha?: string }> {
  const file = join(t.state, "ci-watch.json");
  if (!existsSync(file)) return {};
  return JSON.parse(readFileSync(file, "utf8")) as Record<string, { fixCount: number; lastHandledFailSha?: string; notifiedGreenSha?: string }>;
}

const ciGreenNotifs = (t: Run) => notified(t).filter((n) => /CI-green|ready to review and merge/i.test(n));
const ciCapNotifs = (t: Run) => notified(t).filter((n) => /max CI fixes|still failing after/i.test(n));

test("Ready PR fails CI -> Worker receives trimmed CI log, passes Gate + Reviewer, pushes to guild/<ticket> with 0 new PRs, fixCount=1, then green -> 1 notification", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  await queue(t, "H-01");
  workerChanges(t, passingChange, "H-01");
  const first = await runner(t);
  assert.equal(first.code, 0, first.stderr);
  assert.equal(prCreates(log).length, 1);

  workerChanges(t, { "src/fix.ts": "export const fixed = true;\n" }, "H-01");
  const gh = wrapGhCiFix(t, "fail-1");
  const watch = startGuild(["run", "--watch", "--interval", "1"], { env: t.env });
  try {
    await waitFor(
      () => {
        const entries = Object.values(readCiWatchState(t));
        return entries.some((e) => e.fixCount === 1);
      },
      20_000,
      "fixCount to become 1",
    );

    assert.equal(prCreates(log).length, 1, "must not open a duplicate PR");
    assert.deepEqual(remoteBranches(t, bare), ["feat/add-a-constant-h-01", "main"]);
    assert.equal(t.fixture.git("-C", bare, "show", "feat/add-a-constant-h-01:src/fix.ts"), "export const fixed = true;");

    gh.setMode("green-2");
    await waitFor(() => ciGreenNotifs(t).length >= 1, 10_000, "green CI notification after fix");
    assert.equal(ciGreenNotifs(t).length, 1);

    watch.child.kill("SIGINT");
    await watch.result;
  } finally {
    watch.child.kill("SIGKILL");
  }
});

test("Cap test: with watch.maxCiFixes: 1, a second failing SHA does not launch a Worker and sends 1 cap-reached notification", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  const cfgPath = join(t.env.HOME ?? "", "guild.config.json");
  const cfg = JSON.parse(readFileSync(cfgPath, "utf8")) as Record<string, unknown>;
  cfg.watch = { intervalSeconds: 1, maxCiFixes: 1 };
  writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + "\n");

  await queue(t, "H-01");
  workerChanges(t, passingChange, "H-01");
  const first = await runner(t);
  assert.equal(first.code, 0, first.stderr);

  workerChanges(t, { "src/fix.ts": "export const fixed = true;\n" }, "H-01");
  const gh = wrapGhCiFix(t, "fail-1");
  const watch = startGuild(["run", "--watch", "--interval", "1"], { env: t.env });
  try {
    await waitFor(
      () => Object.values(readCiWatchState(t)).some((e) => e.fixCount === 1),
      20_000,
      "fixCount to reach 1",
    );

    const outcomesBefore = outcomes(t).length;
    gh.setMode("fail-2");
    await waitFor(() => ciCapNotifs(t).length >= 1, 10_000, "cap-reached notification");
    await new Promise((r) => setTimeout(r, 2000));

    assert.equal(ciCapNotifs(t).length, 1, "expected exactly 1 cap-reached notification");
    assert.equal(outcomes(t).length, outcomesBefore, "must not launch a Worker when cap is reached");
    assert.equal(prCreates(log).length, 1);

    watch.child.kill("SIGINT");
    await watch.result;
  } finally {
    watch.child.kill("SIGKILL");
  }
});

test("Negative case: Worker that fails all local Attempts during CI-fix does not push and transitions the Ticket to Blocked", async () => {
  const t = setup();
  const { bare } = withDelivery(t);
  await queue(t, "H-01");
  workerChanges(t, passingChange, "H-01");
  const first = await runner(t);
  assert.equal(first.code, 0, first.stderr);
  const tipBefore = t.fixture.git("-C", bare, "rev-parse", "feat/add-a-constant-h-01");

  workerChanges(t, {}, "H-01");
  wrapGhCiFix(t, "fail-1");
  const watch = startGuild(["run", "--watch", "--interval", "1"], { env: t.env });
  try {
    await waitFor(
      () => outcomes(t).some((o) => o.ticket === "H-01" && o.state === "blocked"),
      45_000,
      "H-01 to become blocked",
    );

    assert.equal(t.fixture.git("-C", bare, "rev-parse", "feat/add-a-constant-h-01"), tipBefore, "must not push when all Attempts fail");
    const board = await today(t.env, "herald");
    assert.match(board.section, /blocked +ticket +H-01 /);

    watch.child.kill("SIGINT");
    await watch.result;
  } finally {
    watch.child.kill("SIGKILL");
  }
});
