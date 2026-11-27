import assert from "node:assert/strict";
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, runGuild, tempDir } from "./harness.ts";
import { outcomes, queue, setup, tasksAxi, today, workerChanges, passingChange } from "./runner-setup.ts";

test("a Ticket whose end was recorded but whose hold failed gets its own hold back on the next run, not the stranded reason", async () => {
  const t = setup();
  await queue(t, "H-02");
  workerChanges(t, passingChange, "H-02");
  const shim = join(tempDir("guild-shim-"), "tasks-axi");
  writeFileSync(shim, `#!/bin/sh\nif [ "$1" = hold ] && [ "$2" = H-02 ]; then echo "error: forced hold failure" >&2; exit 1; fi\nexec tasks-axi "$@"\n`);
  chmodSync(shim, 0o755);
  const first = await runGuild(["run"], { env: { ...t.env, GUILD_TASKS_AXI: shim } });
  assert.equal(first.code, 0, first.stderr);
  assert.equal(outcomes(t).length, 1);

  for (let i = 0; i < 2; i++) {
    const r = await runGuild(["run"], { env: t.env });
    assert.equal(r.code, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /H-02: blocked/);
  }
  const board = await today(t.env, "herald");
  assert.doesNotMatch(board.section, /Runner stopped while/);
  assert.match(board.section, /held +ticket +H-02/);
  assert.equal(outcomes(t).length, 1, "no second outcome line");
});

test("a Ticket that ended Blocked keeps its reason through later runs; a stranded one is marked once", async () => {
  const t = setup();
  await queue(t, "H-02");
  await queue(t, "H-03");
  tasksAxi(t.env.GUILD_BACKLOG, "start", "H-02");
  tasksAxi(t.env.GUILD_BACKLOG, "start", "H-03");
  tasksAxi(t.env.GUILD_BACKLOG, "hold", "H-03", "--kind", "captain", "--reason", "Blocked: needs a different plan");
  for (let i = 0; i < 2; i++) {
    const r = await runGuild(["run"], { env: t.env });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(/H-02: blocked/.test(r.stdout), i === 0, r.stdout);
    assert.doesNotMatch(r.stdout, /H-03: blocked/);
  }
  const board = await today(t.env, "herald");
  assert.ok(board.section.includes("Blocked: needs a different plan\n"), board.section);
  assert.equal(outcomes(t).filter((l) => l.ticket === "H-02").length, 1);
  assert.equal(outcomes(t).filter((l) => l.ticket === "H-03").length, 0);
});
