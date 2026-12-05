import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BACKLOG_TOOL_BIN, runGuild, runSync, tempDir, test } from "../harness.ts";
import { boardHome, type BoardFixture } from "../board-setup.ts";

const MINUTE = 60 * 1000;

/** Add a Ticket entry whose Ticket file says `where: cloud`, put it in flight, and give its Attempt a progress file. */
function addCloudTicket(f: BoardFixture, id: string, progress?: string): void {
  const file = join(tempDir("guild-board-cloud-"), `${id}.md`);
  writeFileSync(file, `---\nproject: herald\nrole: builder\nplaybook: feature\nmodel: gemini-4-hydrogen-low\nkind: build\ndoor: two-way\nred-on-base: no\nwhere: cloud\n---\n# ${id}: a cloud Ticket\n`);
  const r = runSync(BACKLOG_TOOL_BIN, ["add", id, `${id}: a Ticket`, "--kind", "ticket", "--repo", "herald", "--body", file, "--file", f.t.env.GUILD_BACKLOG], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const dir = join(f.t.state, "runs", id, "attempt-1");
  mkdirSync(dir, { recursive: true });
  if (progress !== undefined) writeFileSync(join(dir, "cloud-progress.json"), progress);
  const live = JSON.parse(readFileSync(join(f.t.state, "runner.json"), "utf8")) as { inFlight: string[] };
  live.inFlight.push(id);
  writeFileSync(join(f.t.state, "runner.json"), JSON.stringify(live));
}

const progress = (startedMinutesAgo: number, pushes: number, lastPushMinutesAgo?: number) =>
  JSON.stringify({
    startedAt: new Date(Date.now() - startedMinutesAgo * MINUTE).toISOString(),
    pushes,
    ...(lastPushMinutesAgo === undefined ? {} : { lastSha: "abc", lastPushAt: new Date(Date.now() - lastPushMinutesAgo * MINUTE).toISOString() }),
  });

test("a running cloud Ticket shows its minutes and pushes, the header shows both slot counts, and every line fits --width 45", async () => {
  const f = await boardHome();
  try {
    addCloudTicket(f, "H-05", progress(12, 3, 2));
    const r = await runGuild(["board", "--once", "--width", "45", "--height", "30"], { env: f.t.env });
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /~▛██▜ +H-05 +builder/);
    assert.match(r.stdout, /▙▘▝▟ +cloud 1\/3 +12\/30m +3↑ 2m/);
    assert.match(r.stdout, /▛██▜ +H-02 +builder/);
    assert.match(r.stdout, /▙▘▝▟ +att 2\/3 +turn 23\/80/);
    assert.doesNotMatch(r.stdout, /H-05.*turn/);
    assert.match(r.stdout, /slots 2\/2 +cloud 1\/2/);
    for (const line of r.stdout.split("\n").filter((l) => l !== "")) assert.equal([...line].length, 45, line);
  } finally {
    f.stop();
  }
});

test("a cloud Ticket with no push or no progress file shows its minutes and no last-push time", async () => {
  const f = await boardHome();
  try {
    addCloudTicket(f, "H-05", progress(5, 0));
    addCloudTicket(f, "H-06", "not json");
    const r = await runGuild(["board", "--once", "--width", "60", "--height", "30"], { env: f.t.env });
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /~▛██▜ +H-05 +builder/);
    assert.match(r.stdout, /▙▘▝▟ +cloud 1\/3 +5\/30m +0↑ *│/);
    assert.match(r.stdout, /~▛██▜ +H-06 +builder/);
    assert.match(r.stdout, /▙▘▝▟ +cloud 1\/3 +0\/30m +0↑ *│/);
    assert.match(r.stdout, /slots 2\/2 +cloud 2\/2/);
  } finally {
    f.stop();
  }
});
