/**
 * Zero-token CI watcher Seam tests (watch-and-ci-fix.5).
 * Verifies green, 0-check, and pending+failed CI check notifications via `guild run --watch --interval 1`.
 */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { startGuild, tempDir, test } from "../harness.ts";
import { withDelivery } from "../delivery-setup.ts";
import { notified, passingChange, queue, runner, setup, workerChanges, type Run } from "../runner-setup.ts";

/** Poll `fn` until it returns a truthy value or `timeoutMs` elapses. */
async function waitFor<T>(fn: () => T | undefined | false, timeoutMs = 15_000, label = "condition"): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

/** Wrap stub `gh` so `pr view --json statusCheckRollup,...` returns JSON controlled by a mode file. */
function wrapGhChecks(t: Run, initialMode: string): { setMode: (m: string) => void } {
  const modeFile = join(tempDir("gh-ci-mode-"), "mode");
  writeFileSync(modeFile, initialMode);
  const binDir = tempDir("gh-ci-wrap-");
  const realGh = t.env.PATH?.split(":")[0] ? join(t.env.PATH.split(":")[0], "gh") : "gh";
  const wrapper = join(binDir, "gh");
  writeFileSync(
    wrapper,
    `#!/usr/bin/env bash
mode="$(cat "${modeFile}")"
if [ "$1" = "pr" ] && [ "$2" = "view" ] && [[ "$*" == *"statusCheckRollup"* ]]; then
  case "$mode" in
    pending)
      echo '{"headRefOid":"sha-111","headRefName":"guild/H-01","statusCheckRollup":[{"name":"ci","status":"IN_PROGRESS","conclusion":null}]}'
      exit 0
      ;;
    green)
      echo '{"headRefOid":"sha-111","headRefName":"guild/H-01","statusCheckRollup":[{"name":"ci","status":"COMPLETED","conclusion":"SUCCESS"}]}'
      exit 0
      ;;
    none)
      echo '{"headRefOid":"sha-222","headRefName":"guild/H-01","statusCheckRollup":[]}'
      exit 0
      ;;
    mixed)
      echo '{"headRefOid":"sha-333","headRefName":"guild/H-01","statusCheckRollup":[{"name":"lint","status":"COMPLETED","conclusion":"FAILURE","detailsUrl":"https://github.com/o/r/actions/runs/99/job/1"},{"name":"test","status":"IN_PROGRESS","conclusion":null}]}'
      exit 0
      ;;
  esac
fi
exec "${realGh}" "$@"
`,
    { mode: 0o755 },
  );
  t.env.PATH = `${binDir}:${t.env.PATH ?? ""}`;
  return { setMode: (m: string) => writeFileSync(modeFile, m) };
}

const ciNotifs = (t: Run) =>
  notified(t).filter((n) => !n.startsWith("Guildhall: run finished|") && !n.includes("H-01: ready"));

test("pending check -> 0 notifications; all-green -> exactly 1 notification across 2+ polls", async () => {
  const t = setup();
  withDelivery(t);
  await queue(t, "H-01");
  workerChanges(t, passingChange, "H-01");
  const first = await runner(t);
  assert.equal(first.code, 0, first.stderr);

  const gh = wrapGhChecks(t, "pending");
  const watch = startGuild(["run", "--watch", "--interval", "1"], { env: t.env });
  try {
    await new Promise((r) => setTimeout(r, 2200));
    assert.equal(ciNotifs(t).length, 0, `expected 0 notifications while pending, got: ${ciNotifs(t).join("\n")}`);

    gh.setMode("green");
    await waitFor(() => ciNotifs(t).length >= 1, 10_000, "green CI notification");
    await new Promise((r) => setTimeout(r, 2200));
    assert.equal(ciNotifs(t).length, 1, `expected exactly 1 green notification, got: ${ciNotifs(t).join("\n")}`);
    assert.match(ciNotifs(t)[0], /CI-green|ready to review and merge/i);

    watch.child.kill("SIGINT");
    await watch.result;
  } finally {
    watch.child.kill("SIGKILL");
  }
});

test("0 configured CI checks -> exactly 1 'no CI checks configured' notification across 2+ polls", async () => {
  const t = setup();
  withDelivery(t);
  await queue(t, "H-01");
  workerChanges(t, passingChange, "H-01");
  const first = await runner(t);
  assert.equal(first.code, 0, first.stderr);

  wrapGhChecks(t, "none");
  const watch = startGuild(["run", "--watch", "--interval", "1"], { env: t.env });
  try {
    await waitFor(() => ciNotifs(t).length >= 1, 10_000, "no-CI notification");
    await new Promise((r) => setTimeout(r, 2200));
    assert.equal(ciNotifs(t).length, 1, `expected exactly 1 no-CI notification, got: ${ciNotifs(t).join("\n")}`);
    assert.match(ciNotifs(t)[0], /no CI checks configured/i);

    watch.child.kill("SIGINT");
    await watch.result;
  } finally {
    watch.child.kill("SIGKILL");
  }
});

test("1 failed check + 1 pending check -> waits with 0 notifications until pending check completes", async () => {
  const t = setup();
  withDelivery(t);
  await queue(t, "H-01");
  workerChanges(t, passingChange, "H-01");
  const first = await runner(t);
  assert.equal(first.code, 0, first.stderr);

  wrapGhChecks(t, "mixed");
  const watch = startGuild(["run", "--watch", "--interval", "1"], { env: t.env });
  try {
    await new Promise((r) => setTimeout(r, 2500));
    assert.equal(ciNotifs(t).length, 0, `expected 0 notifications while another check is pending, got: ${ciNotifs(t).join("\n")}`);

    watch.child.kill("SIGINT");
    await watch.result;
  } finally {
    watch.child.kill("SIGKILL");
  }
});
