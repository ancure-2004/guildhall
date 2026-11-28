/**
 * A Cloud Worker's pushed branch goes through the Gate (Day 6 ticket C4.5; ADR 0010), through `guild run` with a stub Cloud Adapter that
 * really pushes `guild/<ticket>` to a bare origin and reports the commit in cloud-done.json, as adapters/agy/cloud-worker.ts does.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, tempDir } from "./harness.ts";
import { outcomes, queue, runner, setup, withOrigin, type Run } from "./runner-setup.ts";

/** A stub Cloud Adapter: pushes one new file on guild/<ticket> (on top of what origin has there), reports the commit, logs "<attempt> <gate report or none> <sha>". */
const PUSHING_ADAPTER = `#!/bin/sh
set -e
w=$(mktemp -d)
git clone -q "$STUB_ORIGIN" "$w/r"
cd "$w/r"
git checkout -q -B "guild/$GUILD_TICKET" "origin/guild/$GUILD_TICKET" 2>/dev/null || git checkout -q -B "guild/$GUILD_TICKET"
mkdir -p src
printf 'export const cloud%s = 1;\\n' "$GUILD_ATTEMPT" > "src/cloud$GUILD_ATTEMPT.ts"
git add .
git -c user.name=cloud -c user.email=cloud@example.com commit -qm "cloud attempt $GUILD_ATTEMPT"
git push -q origin "HEAD:refs/heads/guild/$GUILD_TICKET"
sha=$(git rev-parse HEAD)
printf '{"branch":"guild/%s","commit":"%s"}\\n' "$GUILD_TICKET" "$sha" > "$GUILD_RECORDS/cloud-done.json"
echo "$GUILD_ATTEMPT \${GUILD_GATE_REPORT:-none} $sha" >> "$STUB_CLOUD_LOG"
rm -rf "$w"
`;

/** A cloud Ticket H-02 with an Issue, a bare origin, and the pushing stub as its Cloud Adapter; returns the stub's log path. */
async function cloudTicket(t: Run, verifierExits: Array<0 | 1>): Promise<string> {
  await queue(t, "H-02", "builder", { where: "cloud" });
  t.fixture.setVerifierExits(...verifierExits);
  t.env.STUB_ORIGIN = withOrigin(t);
  mkdirSync(join(t.state, "runs", "H-02"), { recursive: true });
  writeFileSync(join(t.state, "runs", "H-02", "issue.json"), JSON.stringify({ number: 9 }) + "\n");
  const dir = tempDir("guild-cloud-adapter-");
  writeFileSync(join(dir, "adapter.sh"), PUSHING_ADAPTER);
  chmodSync(join(dir, "adapter.sh"), 0o755);
  t.env.GUILD_CLOUD_ADAPTER = join(dir, "adapter.sh");
  t.env.STUB_CLOUD_LOG = join(dir, "cloud.log");
  return t.env.STUB_CLOUD_LOG;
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
  const perAttempt = outcomes(t)[0].perAttempt as Array<{ checkedCommit?: string }>;
  assert.deepEqual(perAttempt.map((a) => a.checkedCommit), lines.map((l) => l[2]));
});

test("a branch moved after the Cloud Worker finished is Blocked with both commits, before the Gate", async () => {
  const t = setup();
  await cloudTicket(t, [0]);
  const dir = tempDir("guild-cloud-liar-");
  writeFileSync(join(dir, "adapter.sh"), PUSHING_ADAPTER.replace('"$GUILD_TICKET" "$sha" >', '"$GUILD_TICKET" "0000000000000000000000000000000000000000" >'));
  chmodSync(join(dir, "adapter.sh"), 0o755);
  t.env.GUILD_CLOUD_ADAPTER = join(dir, "adapter.sh");

  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - cloud: guild\/H-02 on origin is at [0-9a-f]{8}, not the 00000000 the Cloud Worker finished on/);
  assert.doesNotMatch(r.stdout, /Verifier/);
});
