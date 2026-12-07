/**
 * Runner Waiting enforcement and today/board display for `blocked-by:` (watch-and-ci-fix.2).
 * A queued Ticket with unmerged `blocked-by:` blockers is Waiting: `guild run` skips it,
 * `guild run <id>` refuses it, `guild today` shows `waiting on <ids>`, and once blockers land
 * the next `guild run` picks it up automatically.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runGuild, test } from "../harness.ts";
import { withDelivery } from "../delivery-setup.ts";
import { passingChange, queue, runner, setup, workerChanges, type Run } from "../runner-setup.ts";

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

test("guild run skips Waiting Ticket, logs waiting on, guild today shows it, guild run <id> refuses, and lands+runs after merge", async () => {
  const t = setup();
  withDelivery(t);
  await queue(t, "H-01");
  await queueBlocked(t, "H-02", ["H-01"]);
  await queue(t, "H-03");
  workerChanges(t, passingChange, "H-01");
  workerChanges(t, passingChange, "H-02");
  workerChanges(t, passingChange, "H-03");

  const first = await runner(t);
  assert.equal(first.code, 0, first.stderr);
  assert.match(first.stdout, /H-01: ready/);
  assert.match(first.stdout, /H-03: ready/);
  assert.match(first.stdout, /H-02: waiting on H-01/);
  assert.doesNotMatch(first.stdout, /H-02: ready/);

  const today = await runGuild(["today"], t);
  assert.equal(today.code, 0, today.stderr);
  assert.match(today.stdout, /H-02.*waiting on H-01|waiting on H-01/);

  const direct = await runGuild(["run", "H-02"], t);
  assert.equal(direct.code, 1);
  assert.match(direct.stdout + direct.stderr, /H-01/);

  t.env.STUB_GH_PR_STATE = "merged";
  t.env.STUB_GH_MERGED_AT = "2026-11-20T10:00:00.000Z";
  const second = await runner(t);
  assert.equal(second.code, 0, second.stderr);
  assert.match(second.stdout, /H-02: ready/);
});
