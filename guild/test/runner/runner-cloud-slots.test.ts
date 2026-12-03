/**
 * Cloud slots apart from local slots (Day 6 ticket C4.3; ADR 0010): through `guild run` with the stub Adapter, local Tickets fill up to
 * `workers` and `where: cloud` Tickets up to `cloud.workers`, independently.
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, tempDir } from "../harness.ts";
import { outcomes, passingChange, queue, runner, setup, withCloudProject, workerChanges, type Run } from "../runner-setup.ts";

/** A settings file for this run. */
function withConfig(t: Run, config: unknown): void {
  const file = join(tempDir("guild-config-"), "guild.config.json");
  writeFileSync(file, JSON.stringify(config));
  t.env.GUILD_CONFIG = file;
}

/** A stub Cloud Adapter that logs "start/end <ticket>" to $STUB_WORK_LOG and waits for both cloud Tickets and a local Ticket to start before exiting 4. */
function withCloudStub(t: Run, ids: string[]): void {
  const file = join(tempDir("guild-cloud-stub-"), "cloud.sh");
  const script = [
    "#!/bin/sh",
    'echo "start $GUILD_TICKET" >> "$STUB_WORK_LOG"',
    "i=0",
    "while [ $i -lt 200 ]; do",
    '  c=$(grep -c "^start H-0[45]$" "$STUB_WORK_LOG" 2>/dev/null || echo 0)',
    '  l=$(grep -c "^start H-0[23]$" "$STUB_WORK_LOG" 2>/dev/null || echo 0)',
    '  if [ "$c" -ge 2 ] && [ "$l" -ge 1 ]; then break; fi',
    "  sleep 0.05",
    "  i=$((i + 1))",
    "done",
    'echo "end $GUILD_TICKET" >> "$STUB_WORK_LOG"',
    'echo "stub stop" > "$GUILD_RECORDS/cloud-stop.txt"',
    "exit 4",
    "",
  ].join("\n");
  writeFileSync(file, script);
  chmodSync(file, 0o755);
  t.env.GUILD_CLOUD_ADAPTER = file;
  withCloudProject(t);
  for (const id of ids) {
    mkdirSync(join(t.state, "runs", id), { recursive: true });
    writeFileSync(join(t.state, "runs", id, "issue.json"), JSON.stringify({ number: 1 }) + "\n");
  }
}

/** The most of `ids` working at once, from a STUB_WORK_LOG of "start"/"end <ticket> <ms>" lines. */
function maxAtOnce(log: string, ids: string[]): number {
  let now = 0;
  let max = 0;
  for (const line of log.split("\n")) {
    const [kind, ticket] = line.split(" ");
    if (!ids.includes(ticket)) continue;
    if (kind === "start") max = Math.max(max, ++now);
    else if (kind === "end") now--;
  }
  return max;
}

test("two local and two cloud Tickets with workers 1 and cloud.workers 2: at most 1 local and 2 cloud at once, and all four end", async () => {
  const t = setup();
  await queue(t, "H-02", "builder", { where: "local" });
  await queue(t, "H-03", "builder", { where: "local" });
  await queue(t, "H-04", "builder", { where: "cloud" });
  await queue(t, "H-05", "builder", { where: "cloud" });
  workerChanges(t, passingChange, "H-02");
  workerChanges(t, { "src/three.ts": "export const three = 3;\n" }, "H-03");
  withCloudStub(t, ["H-04", "H-05"]);
  withConfig(t, { workers: 1, cloud: { workers: 2 } });
  t.env.STUB_WORK_LOG = join(tempDir("guild-cloud-slots-"), "work.log");
  t.env.STUB_WORK_MS = "1500";

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const log = readFileSync(t.env.STUB_WORK_LOG, "utf8");
  assert.equal(maxAtOnce(log, ["H-02", "H-03"]), 1, "one local Worker at a time");
  assert.equal(maxAtOnce(log, ["H-04", "H-05"]), 2, "two cloud Workers ran at once");
  assert.equal(maxAtOnce(log, ["H-02", "H-03", "H-04", "H-05"]), 3, "the cloud slots came on top of the local one");
  assert.equal(outcomes(t).filter((o) => o.state === "held").length, 2, "the local Tickets were held");
  assert.equal(outcomes(t).filter((o) => o.state === "blocked" && o.where === "cloud").length, 2, "the stub stopped both cloud Tickets");
});
