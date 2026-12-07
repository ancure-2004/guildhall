/**
 * Watch mode (`guild run --watch --interval <sec>`) Seam tests (watch-and-ci-fix.3).
 * Verifies zero-token poll loop, `runner.json` `watching` state, landing a merged blocker
 * and immediately running its unblocked dependent, clean `SIGINT` exit, and non-watch exit.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runGuild, startGuild, tempDir, test } from "../harness.ts";
import { withDelivery } from "../delivery-setup.ts";
import { outcomes, passingChange, queue, runner, setup, workerChanges, type Run } from "../runner-setup.ts";

/** Queue a Ticket with `blocked-by:` via `guild ticket add`. */
async function queueBlocked(t: Run, id: string, blockedBy: string[]): Promise<void> {
  const file = join(t.state, "tickets", "herald", `${id}.md`);
  mkdirSync(dirname(file), { recursive: true });
  const content = [
    "---",
    "project: herald",
    "role: builder",
    "playbook: feature",
    "model: gemini-4-hydrogen-low",
    "door: two-way",
    "red-on-base: no",
    `blocked-by: ${blockedBy.join(", ")}`,
    "---",
    `# ${id}: Dependent ticket`,
    "free text",
    "",
  ].join("\n");
  writeFileSync(file, content);
  const r = await runGuild(["ticket", "add", file], t);
  assert.equal(r.code, 0, r.stderr);
}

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

test("guild run --watch --interval 1 records watching, lands merged blocker, runs dependent, and exits cleanly on SIGINT", async () => {
  const t = setup();
  withDelivery(t);
  await queue(t, "H-01");
  await queueBlocked(t, "H-02", ["H-01"]);
  workerChanges(t, passingChange, "H-01");
  workerChanges(t, passingChange, "H-02");

  // Run once without --watch so H-01 is Ready (open PR) and H-02 is Waiting.
  const first = await runner(t);
  assert.equal(first.code, 0, first.stderr);
  assert.match(first.stdout, /H-01: ready/);
  assert.match(first.stdout, /H-02: waiting on H-01/);

  // Wrap `gh` in a temp dir so we can flip PR state from open -> merged while --watch is running.
  const stateFile = join(tempDir("gh-state-"), "state");
  writeFileSync(stateFile, "open");
  const binDir = tempDir("gh-wrap-");
  const realGh = t.env.PATH?.split(":")[0] ? join(t.env.PATH.split(":")[0], "gh") : "gh";
  const wrapper = join(binDir, "gh");
  writeFileSync(
    wrapper,
    `#!/usr/bin/env bash\nexport STUB_GH_PR_STATE="$(cat "${stateFile}")"\nexport STUB_GH_MERGED_AT="2026-11-20T10:00:00.000Z"\nexec "${realGh}" "$@"\n`,
    { mode: 0o755 },
  );
  t.env.PATH = `${binDir}:${t.env.PATH ?? ""}`;

  const runnerJson = join(t.state, "runner.json");
  const watch = startGuild(["run", "--watch", "--interval", "1"], { env: t.env });
  try {
    // Wait until runner.json records watching.
    const live = await waitFor(() => {
      if (!existsSync(runnerJson)) return false;
      const data = JSON.parse(readFileSync(runnerJson, "utf8")) as { watching?: { intervalSeconds: number; nextPollAt: string } };
      return data.watching;
    }, 10_000, "runner.json watching");
    assert.equal(live.intervalSeconds, 1);
    assert.ok(live.nextPollAt, "nextPollAt should be set");

    // Switch H-01 PR to merged; next poll should land H-01 and run H-02 to Ready.
    writeFileSync(stateFile, "merged");
    await waitFor(
      () => outcomes(t).some((o) => o.ticket === "H-02" && o.state === "ready"),
      15_000,
      "H-02 ready after H-01 merged",
    );

    // Send SIGINT and verify clean exit and runner.json removal.
    watch.child.kill("SIGINT");
    const res = await watch.result;
    assert.equal(res.code, 0, res.stderr);
    assert.equal(existsSync(runnerJson), false, "runner.json should be removed on SIGINT");
  } finally {
    watch.child.kill("SIGKILL");
  }
});

test("guild run without --watch exits immediately when only Waiting Tickets remain", async () => {
  const t = setup();
  withDelivery(t);
  await queue(t, "H-01");
  await queueBlocked(t, "H-02", ["H-01"]);
  workerChanges(t, passingChange, "H-01");

  const first = await runner(t);
  assert.equal(first.code, 0, first.stderr);
  assert.match(first.stdout, /H-01: ready/);

  // Second run without --watch: H-01 is still open, H-02 is Waiting -> exits immediately.
  const second = await runner(t);
  assert.equal(second.code, 0, second.stderr);
  assert.match(second.stdout, /H-02: waiting on H-01/);
});
