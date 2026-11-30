import assert from "node:assert/strict";
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "../harness.ts";
import { lockFile, outcomes, passingChange, queue, runner, setup, workerChanges, type Run } from "../runner-setup.ts";

/**
 * A fake Verifier that writes one PNG per journey. The Attempt's run (no VERIFY_JOURNEYS) writes every journey in FIXTURE_JOURNEYS,
 * or fails when FIXTURE_AFTER_FAIL is set. The base run (VERIFY_JOURNEYS set) writes the journeys it is given, except FIXTURE_BASE_SKIP,
 * or fails when FIXTURE_BASE is "fail", and it records the journeys it was given. Every run prints its start and end time (ns) as
 * "T start" and "T end" lines, which the queue test reads back from each verify.log.
 */
const VERIFIER = `#!/bin/sh
cd "$(dirname "$0")" || exit 2
echo "T start $(date +%s%N)"
trap 'echo "T end $(date +%s%N)"' EXIT
sleep 1
out="$VERIFY_EVIDENCE_DIR"
mkdir -p "$out"
shot() { printf '\\211PNG\\r\\n\\032\\n%s' "$2" > "$1"; }
if [ -z "$VERIFY_JOURNEYS" ]; then
  [ -n "$FIXTURE_AFTER_FAIL" ] && exit 1
  for j in $(echo "$FIXTURE_JOURNEYS" | tr , ' '); do
    mkdir -p "$out/$(dirname "$j")"
    shot "$out/$j.png" after
  done
  exit 0
fi
printf '%s' "$VERIFY_JOURNEYS" > "$out/journeys.txt"
[ "$FIXTURE_BASE" = fail ] && { echo "base broke" >&2; exit 1; }
for j in $(echo "$VERIFY_JOURNEYS" | tr , ' '); do
  [ "$j" = "$FIXTURE_BASE_SKIP" ] && continue
  mkdir -p "$out/$(dirname "$j")"
  shot "$out/$j.png" before
done
exit 0
`;

/** The journeys the branch's run screenshots: a nested one, a top-level one, and one the base run never has (a new journey). */
const JOURNEYS = "login,checkout/cart,signup";

/** Commit the screenshot Verifier to the fixture's main, so every Ticket copy has it. */
function screenshotVerifier(t: Run, env: Record<string, string>): void {
  t.fixture.write("verify", VERIFIER);
  chmodSync(join(t.fixture.dir, "verify"), 0o755);
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "screenshot verifier");
  Object.assign(t.env, { FIXTURE_JOURNEYS: JOURNEYS, FIXTURE_BASE_SKIP: "signup" }, env);
}

type Pair = { after: string; before: string };

/** The before.json of Attempt 1, as its pairs keyed by the after screenshot's path. */
function pairsOf(t: Run): { base: string; pairs: Record<string, string> } {
  const index = JSON.parse(readFileSync(join(t.evidence, "H-02", "attempt-1", "before.json"), "utf8")) as { baseRun: string; journeys: Pair[] };
  return { base: index.baseRun, pairs: Object.fromEntries(index.journeys.map((p) => [p.after, p.before])) };
}

test("a visual: yes Ticket's before run pairs each after screenshot with its base screenshot, and a journey the base lacks is new", async () => {
  const t = setup();
  screenshotVerifier(t, {});
  await queue(t, "H-02", "builder", { visual: true });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
  const { base, pairs } = pairsOf(t);
  assert.equal(base, "ran");
  assert.deepEqual(pairs, { "login.png": "login.png", "checkout/cart.png": "checkout/cart.png", "signup.png": "new" });
  const before = join(t.evidence, "H-02", "attempt-1", "before");
  assert.ok(existsSync(join(before, "login.png")));
  assert.ok(existsSync(join(before, "checkout", "cart.png")));
  assert.equal(existsSync(join(before, "signup.png")), false);
  assert.equal(readFileSync(join(before, "journeys.txt"), "utf8"), "checkout/cart,login,signup", "the base run gets the after run's journeys");
  assert.equal(outcomes(t)[0].state, "held");
});

test("a visual: no Ticket runs no base Verifier and writes no before folder or before.json", async () => {
  const t = setup();
  screenshotVerifier(t, {});
  await queue(t, "H-02", "builder", { visual: false });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
  assert.equal(existsSync(join(t.evidence, "H-02", "attempt-1", "login.png")), true, "the after run still ran");
  assert.equal(existsSync(join(t.evidence, "H-02", "attempt-1", "before")), false);
  assert.equal(existsSync(join(t.evidence, "H-02", "attempt-1", "before.json")), false);
});

/** The start and end of each Verifier run in one folder's verify.log, as [start, end] in nanoseconds (the run's own times). */
function runIntervals(log: string): Array<[bigint, bigint]> {
  const times = [...log.matchAll(/^T (start|end) (\d+)$/gm)].map((m) => [m[1], BigInt(m[2])] as const);
  const runs: Array<[bigint, bigint]> = [];
  for (let i = 0; i + 1 < times.length; i += 2) runs.push([times[i][1], times[i + 1][1]]);
  return runs;
}

test("the base run waits its turn in the Verifier queue: no two Verifier runs overlap, base runs included", async () => {
  const t = setup();
  screenshotVerifier(t, {});
  await queue(t, "H-02", "builder", { visual: true });
  await queue(t, "H-03", "builder", { visual: true });
  workerChanges(t, passingChange, "H-02");
  workerChanges(t, passingChange, "H-03");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const logs = ["H-02", "H-03"].flatMap((id) => [
    join(t.evidence, id, "attempt-1", "verify.log"),
    join(t.evidence, id, "attempt-1", "before", "verify.log"),
  ]);
  const runs = logs.flatMap((file) => runIntervals(readFileSync(file, "utf8")));
  assert.equal(runs.length, 4, "each Ticket ran its branch run and its base run");
  runs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  for (let i = 1; i < runs.length; i++) {
    assert.ok(runs[i][0] >= runs[i - 1][1], `Verifier runs overlap: ${JSON.stringify(runs.map(([a, b]) => [String(a), String(b)]))}`);
  }
  assert.equal(existsSync(lockFile(t)), false, "the queue is released at the end");
});

test("a failing base run still passes the Ticket, and every journey shows new", async () => {
  const t = setup();
  screenshotVerifier(t, { FIXTURE_BASE: "fail" });
  await queue(t, "H-02", "builder", { visual: true });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
  assert.match(r.stdout, /H-02: before run: failed: Verifier exit 1/);
  const { base, pairs } = pairsOf(t);
  assert.match(base, /^failed: Verifier exit 1/);
  assert.deepEqual(pairs, { "login.png": "new", "checkout/cart.png": "new", "signup.png": "new" });
});

test("a Ticket whose after run fails gets no base run", async () => {
  const t = setup();
  screenshotVerifier(t, { FIXTURE_AFTER_FAIL: "1" });
  await queue(t, "H-02", "builder", { visual: true });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - 3 Attempts failed; last: Verifier: exit 1/);
  assert.equal(existsSync(join(t.evidence, "H-02", "attempt-1", "before")), false);
  assert.equal(existsSync(join(t.evidence, "H-02", "attempt-1", "before.json")), false);
});
