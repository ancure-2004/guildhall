/**
 * A Cloud Worker's pushed branch goes through the Gate (Day 6 ticket C4.5; ADR 0010), through `guild run` with a stub Cloud Adapter that
 * really pushes `guild/<ticket>` to a bare origin and reports the commit in cloud-done.json, as adapters/agy/cloud-worker.ts does.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "../harness.ts";
import { outcomes, PUSHING_CLOUD_ADAPTER, queue, runner, setup, withCloudAdapter, withOrigin, type Run } from "../runner-setup.ts";

/** A cloud Ticket H-02 with an Issue, a bare origin, and the pushing stub as its Cloud Adapter; returns the stub's log path. */
async function cloudTicket(t: Run, verifierExits: Array<0 | 1>): Promise<string> {
  await queue(t, "H-02", "builder", { where: "cloud" });
  t.fixture.setVerifierExits(...verifierExits);
  const bare = withOrigin(t);
  mkdirSync(join(t.state, "runs", "H-02"), { recursive: true });
  writeFileSync(join(t.state, "runs", "H-02", "issue.json"), JSON.stringify({ number: 9 }) + "\n");
  return withCloudAdapter(t, bare);
}

/** The stub's log lines as [attempt, gate report, sha]. */
const logLines = (file: string): string[][] => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => l.split(" ")) : []);

test("the pushed branch reaches the Gate: the copy is remade at the pushed commit, the Gate passes it, and checkedCommit is that commit", async () => {
  const t = setup();
  const log = await cloudTicket(t, [0]);

  const r = await runner(t);
  const [[attempt, report, sha]] = logLines(log);
  assert.equal(attempt, "1");
  assert.equal(report, "none");
  assert.match(r.stdout, new RegExp(`H-02: copy remade at guild/H-02 ${sha.slice(0, 8)}`));
  assert.doesNotMatch(r.stdout, /attempt 1 failed/);
  const perAttempt = outcomes(t)[0].perAttempt as Array<{ checkedCommit?: string }>;
  assert.equal(perAttempt[0].checkedCommit, sha);
});

test("a pushed branch that fails the Gate: each later Attempt's Cloud Worker gets the Gate report and pushes on the same branch", async () => {
  const t = setup();
  /** The fake Verifier counts its runs inside the Ticket's copy, which a cloud Ticket gets afresh each Attempt, so it fails every time here. */
  const log = await cloudTicket(t, [1]);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: attempt 1 failed at Verifier/);
  const lines = logLines(log);
  assert.equal(lines.length, 3, r.stdout);
  assert.deepEqual(lines.map((l) => l[0]), ["1", "2", "3"]);
  assert.equal(lines[0][1], "none");
  assert.match(lines[1][1], /attempt-2\/gate-report\.md$/);
  assert.match(lines[2][1], /attempt-3\/gate-report\.md$/);
  assert.equal(new Set(lines.map((l) => l[2])).size, 3, "each Attempt pushed a new commit on the same branch");
  assert.doesNotMatch(r.stdout, /Worker exited [1-9]/, r.stdout);
  const perAttempt = outcomes(t)[0].perAttempt as Array<{ checkedCommit?: string }>;
  assert.deepEqual(perAttempt.map((a) => a.checkedCommit), lines.map((l) => l[2]), r.stdout);
});

test("a branch moved after the Cloud Worker finished is Blocked with both commits, before the Gate", async () => {
  const t = setup();
  await cloudTicket(t, [0]);
  withCloudAdapter(t, t.env.STUB_ORIGIN ?? "", PUSHING_CLOUD_ADAPTER.replace('"$GUILD_TICKET" "$sha" >', '"$GUILD_TICKET" "0000000000000000000000000000000000000000" >'));

  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - cloud: guild\/H-02 on origin is at [0-9a-f]{8}, not the 00000000 the Cloud Worker finished on/);
  assert.doesNotMatch(r.stdout, /Verifier/);
});
