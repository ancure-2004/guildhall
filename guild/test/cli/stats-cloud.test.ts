import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, tempDir, test } from "../harness.ts";

const DAY = 24 * 3600 * 1000;

/** One outcome line written `daysAgo` days before now; `where` is left out when undefined (the lines written before C4.4). */
function line(daysAgo: number, ticket: string, project: string, state: string, where?: string): string {
  return JSON.stringify({ at: new Date(Date.now() - daysAgo * DAY).toISOString(), ticket, project, state, turns: 10, attempts: 1, reviewMustFix: [], ...(where === undefined ? {} : { where }) });
}

/** A state folder whose outcomes.jsonl is the given lines. */
function stateWith(lines: string[]): string {
  const state = tempDir("guild-stats-cloud-");
  writeFileSync(join(state, "outcomes.jsonl"), lines.join("\n") + "\n");
  return state;
}

/** The `where:` line printed under a Project's row. */
function whereLine(out: string, project: string): string {
  const rows = out.split("\n");
  const at = rows.findIndex((l) => l.startsWith(`${project} `));
  assert.ok(at >= 0, `no ${project} row in:\n${out}`);
  return rows[at + 1].trim();
}

test("guild stats: the where line splits Landed and Blocked by local, cloud and where-less lines", async () => {
  const state = stateWith([
    line(2, "H-01", "herald", "ready", "cloud"),
    line(1, "H-01", "herald", "landed"),
    line(3, "H-02", "herald", "ready"),
    line(3, "H-02", "herald", "landed"),
    line(5, "H-06", "herald", "blocked", "cloud"),
    line(2, "H-06", "herald", "ready", "local"),
    line(1, "H-06", "herald", "landed"),
    line(4, "H-03", "herald", "blocked", "local"),
    line(4, "H-04", "herald", "blocked", "cloud"),
    line(4, "H-05", "herald", "blocked"),
    line(2, "H-07", "herald", "held", "cloud"),
  ]);
  const r = await runGuild(["stats"], { env: { GUILD_STATE: state } });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(whereLine(r.stdout, "herald"), "where: local 2 landed, 2 blocked · cloud 1 landed, 1 blocked");
  assert.match(r.stdout, /^herald +3 .*50% \(3\/6\)/m);
});

test("guild stats: a Project with no cloud lines shows cloud 0 landed, 0 blocked", async () => {
  const state = stateWith([line(2, "T-1", "tiny", "blocked"), line(2, "T-2", "tiny", "ready"), line(1, "T-2", "tiny", "landed")]);
  const r = await runGuild(["stats"], { env: { GUILD_STATE: state } });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(whereLine(r.stdout, "tiny"), "where: local 1 landed, 1 blocked · cloud 0 landed, 0 blocked");
});
