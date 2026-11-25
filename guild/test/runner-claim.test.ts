import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { startGuild, tempDir } from "./harness.ts";
import { outcomes, queue, setup } from "./runner-setup.ts";

test("two guild runs started at the same moment: one runs, the other is refused, and no Ticket is Blocked as stranded", async () => {
  const t = setup();
  await queue(t);
  const release = join(tempDir("guild-release-"), "release");
  t.env.STUB_WAIT_FILE = release;

  const a = startGuild(["run"], { env: t.env });
  const b = startGuild(["run"], { env: t.env });
  try {
    const ended = await Promise.race([
      a.result.then((r) => ({ r, run: a })),
      b.result.then((r) => ({ r, run: b })),
    ]);
    assert.equal(ended.r.code, 1, ended.r.stdout + ended.r.stderr);
    assert.match(ended.r.stderr, /a Runner is already running since \d\d:\d\d \(pid \d+\); wait for it or stop it/);
    const winner = ended.run === a ? b : a;

    writeFileSync(release, "");
    const won = await winner.result;
    assert.equal(won.code, 0, won.stderr);
    assert.match(won.stdout, /H-02: attempt 1 of 3/);

    const lines = outcomes(t);
    assert.equal(lines.length, 1, "one Ticket, one outcome");
    assert.doesNotMatch(String(lines[0].reason), /Runner stopped/);
  } finally {
    writeFileSync(release, "");
    a.child.kill("SIGKILL");
    b.child.kill("SIGKILL");
  }
});
