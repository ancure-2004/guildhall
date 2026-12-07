import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, test } from "../harness.ts";
import { boardHome } from "../board-setup.ts";

test("guild today and guild board --once show watching state when RunnerLive.watching is set", async () => {
  const f = await boardHome();
  try {
    const runnerPath = join(f.t.state, "runner.json");
    const nextPollAt = new Date(Date.now() + 42_000).toISOString();
    writeFileSync(
      runnerPath,
      JSON.stringify({
        pid: process.pid,
        startedAt: new Date().toISOString(),
        limits: { local: 2, cloud: 2 },
        running: {},
        watching: { intervalSeconds: 60, nextPollAt },
      }),
    );

    const today = await runGuild(["today"], { env: f.t.env });
    assert.equal(today.code, 0, today.stderr);
    assert.match(today.stdout, /watching/i);
    assert.match(today.stdout, /60s/);

    const board = await runGuild(["board", "--once", "--width", "60", "--height", "30"], { env: f.t.env });
    assert.equal(board.code, 0, board.stderr);
    assert.match(board.stdout, /watching/i);
    assert.match(board.stdout, /60s/);
  } finally {
    f.stop();
  }
});

test("guild today and guild board --once do not show watching when RunnerLive.watching is absent", async () => {
  const f = await boardHome();
  try {
    const today = await runGuild(["today"], { env: f.t.env });
    assert.equal(today.code, 0, today.stderr);
    assert.doesNotMatch(today.stdout, /watching/i);

    const board = await runGuild(["board", "--once", "--width", "60", "--height", "30"], { env: f.t.env });
    assert.equal(board.code, 0, board.stderr);
    assert.doesNotMatch(board.stdout, /watching/i);
  } finally {
    f.stop();
  }
});
