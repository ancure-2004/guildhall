/**
 * The Gate's view of a Ticket's copy, after the review of ticket 16: the folders the Runner clones into lie outside every
 * boxed bind and are refused when anything is already there; the decision is checked again after the last Gate step; a huge
 * file is never hashed or read; a swapped submodule path counts as changed. Real bwrap and the Runner, against a fixture Project.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { queue, setup } from "../runner-setup.ts";
import { oneAttempt, passingWorker, runBounded } from "../runner-box-helpers.ts";
import { test } from "../harness.ts";

/** A run of the Ticket H-02 that ended, or a failed test. */
async function ended(t: Parameters<typeof queue>[0]) {
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended");
  return r;
}

/** An empty folder under /var/tmp (the Box's /tmp is a fresh tmpfs, so a link target there would be invisible to it), removed by `done`. */
function target(): { dir: string; done: () => void } {
  const dir = mkdtempSync("/var/tmp/guild-redirect-");
  return { dir, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("a Seam test that plants records/base-checkout as a link to another folder cannot redirect red-on-base: nothing appears in the link's target", async () => {
  const t = setup();
  oneAttempt(t);
  const away = target();
  try {
    const records = join(t.state, "runs", "H-02", "attempt-1");
    await queue(t, "H-02", "builder", { redOnBase: true, seamTests: [`ln -sfn '${away.dir}' '${records}/base-checkout'; test -f src/new.ts`] });
    passingWorker(t);
    const r = await ended(t);
    assert.match(r.stdout, /H-02: held/);
    assert.deepEqual(readdirSync(away.dir), [], "nothing was cloned or copied through the link");
  } finally {
    away.done();
  }
});

test("a path where the base checkout would go that already exists, link or not, is refused: the Ticket is Blocked naming it, and the link's target stays empty", async () => {
  const t = setup();
  oneAttempt(t);
  const away = target();
  try {
    const planted = join(t.state, "runs", "H-02", "base-attempt-1");
    mkdirSync(dirname(planted), { recursive: true });
    symlinkSync(away.dir, planted);
    await queue(t, "H-02", "builder", { redOnBase: true, seamTests: ["test -f src/new.ts"] });
    passingWorker(t);
    const r = await ended(t);
    assert.match(r.stdout, /H-02: blocked - the base checkout for red-on-base could not be made: .*base-attempt-1 already exists/);
    assert.deepEqual(readdirSync(away.dir), [], "nothing was cloned through the link");
  } finally {
    away.done();
  }
});

test("a dangling link where the Ticket's copy would go is refused, and what it points at is never made", async () => {
  const t = setup();
  oneAttempt(t);
  const away = target();
  try {
    const gone = join(away.dir, "never");
    symlinkSync(gone, join(t.projects, "herald--H-02"));
    await queue(t);
    passingWorker(t);
    const r = await ended(t);
    assert.match(r.stdout, /H-02: blocked - .*already exists/);
    assert.deepEqual(readdirSync(away.dir), []);
  } finally {
    away.done();
  }
});

test("a Seam test that rewrites ./verify Blocks the Ticket: a Seam step changed the Ticket's files (day-5 ticket 02)", async () => {
  const t = setup();
  oneAttempt(t);
  await queue(t, "H-02", "builder", { seamTests: ["echo '# rewritten by a Seam test' >> verify"] });
  passingWorker(t);
  const r = await ended(t);
  assert.match(r.stdout, /H-02: blocked - a Seam step changed the Ticket's files: verify/);
});

test("a Gate step that changes nothing the Worker had not changed does not trip the check: a Seam test that only reads passes", async () => {
  const t = setup();
  oneAttempt(t);
  await queue(t, "H-02", "builder", { seamTests: ["test -f src/new.ts"] });
  passingWorker(t);
  const r = await ended(t);
  assert.match(r.stdout, /H-02: held/);
});

test("a tracked file replaced by a sparse file of 200 GB is reported changed without being hashed or read: the run ends, and the switched-off step refuses the unreadable code file", async () => {
  const t = setup();
  oneAttempt(t);
  await queue(t);
  passingWorker(t);
  t.env.STUB_BOXED_CMD = "truncate -s 200G src/a.ts && ls -l src/a.ts > sparse-probe.txt";
  const r = await ended(t);
  assert.match(r.stdout, /H-02: attempt 1 failed at no switching checks off: the Gate could not read the lines src\/a\.ts adds/);
});

test("a submodule path replaced by a file is reported changed, and an untouched one is not", async () => {
  for (const swap of [true, false]) {
    const t = setup();
    oneAttempt(t);
    t.fixture.git("update-index", "--add", "--cacheinfo", `160000,${t.fixture.baseSha},checks/sub`);
    t.fixture.git("commit", "-q", "-m", "a submodule path");
    mkdirSync(join(t.fixture.dir, "checks", "sub"), { recursive: true });
    await queue(t);
    passingWorker(t);
    if (swap) t.env.STUB_BOXED_CMD = "rmdir checks/sub && echo not-a-submodule > checks/sub";
    const r = await ended(t);
    if (swap) assert.match(r.stdout, /H-02: attempt 1 failed at allowed files and lint: .*checks\/sub/);
    else assert.match(r.stdout, /H-02: held/);
  }
});
