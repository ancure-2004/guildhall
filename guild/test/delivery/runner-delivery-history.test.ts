/** Delivery checks every commit of the branch, not only its tip (day-4 ticket 10 review): the Worker's small commits are kept, so each one is held to what the Gate checked. */
import assert from "node:assert/strict";
import { chmodSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "../harness.ts";
import { ghCalls, privateWords, remoteBranches, withDelivery } from "../delivery-setup.ts";
import { outcomes, passingChange, queue, runner, setup, workerChanges, type Run } from "../runner-setup.ts";

const COMMIT = "git -c user.name=x -c user.email=x@example.invalid commit -q";

/** After a Blocked delivery: nothing pushed, no gh call, the copy kept. */
function assertNothingLeft(t: Run, bare: string, log: string): void {
  assert.deepEqual(remoteBranches(t, bare), ["main"]);
  assert.equal(ghCalls(log).length, 0);
  assert.equal(existsSync(join(t.projects, "herald--H-02")), true);
}

test("a workflow file under .github is refused at the Gate during the Attempt, for every Role", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, { ...passingChange, ".github/workflows/ci.yml": "on: push\n" });
  const r = await runner(t);
  assert.match(r.stdout, /H-02: attempt 1 failed at allowed files and lint: .*\.github\/workflows\/ci\.yml/);
});

test("a secret added in an early commit and deleted in a later one is refused: the path was never in what the Gate checked", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  await queue(t);
  workerChanges(t, passingChange);
  t.env.STUB_BOXED_CMD = `echo hidden > temp.txt && git add temp.txt && ${COMMIT} -m temp && git rm -q temp.txt && ${COMMIT} -m drop`;
  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - commit [0-9a-f]{8} changes temp\.txt, which the Gate did not check/);
  assertNothingLeft(t, bare, log);
});

test("a private word in an intermediate commit's file, rewritten in the tip, still Blocks", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  privateWords(t, "bluebird");
  await queue(t);
  workerChanges(t, passingChange);
  t.env.STUB_BOXED_CMD = `echo 'for Bluebird' > src/new.ts && git add src/new.ts && ${COMMIT} -m early && echo 'export const n = 2;' > src/new.ts && ${COMMIT} -qam late`;
  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - a private word or a local folder path is in src\/new\.ts:1 \(commit [0-9a-f]{8}\)/);
  assert.equal(outcomes(t)[0].state, "blocked");
  assertNothingLeft(t, bare, log);
});

test("a branch with a merge commit is refused: the history must be a line from the base", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  await queue(t);
  workerChanges(t, passingChange);
  t.env.STUB_BOXED_CMD = `git checkout -q -b side HEAD~1 && echo x > side.txt && git add side.txt && ${COMMIT} -m side && git checkout -q feat/add-a-constant-h-02 && git -c user.name=x -c user.email=x@example.invalid merge -q --no-ff -m merged side && git rm -q side.txt && ${COMMIT} -m unside`;
  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - .*(merge commit|not a straight line)/);
  assertNothingLeft(t, bare, log);
});

for (const message of ["Fixes #7", "see GH-12", "thanks @someone", "Closes\nowner/repo#3"]) {
  test(`a commit message that would act on GitHub (${JSON.stringify(message)}) Blocks, naming the commit and not the text`, async () => {
    const t = setup();
    const { bare, log } = withDelivery(t);
    await queue(t);
    workerChanges(t, passingChange);
    t.env.STUB_BOXED_CMD = `echo '// more' >> src/new.ts && ${COMMIT} -qam '${message}'`;
    const r = await runner(t);
    assert.match(r.stdout, /H-02: blocked - .* in commit [0-9a-f]{8} \(its message would close an issue, link a reference or mention someone on GitHub\)/);
    assert.equal(r.stdout.includes(message.split("\n")[0]), false);
    assertNothingLeft(t, bare, log);
  });
}

test("a branch of more than 100 commits Blocks with a split-the-Ticket reason", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  await queue(t);
  workerChanges(t, passingChange);
  t.env.STUB_BOXED_CMD = `for i in $(seq 101); do echo "// $i" >> src/new.ts; ${COMMIT} -qam "step $i"; done`;
  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - the branch has 102 commits, over the 100 a PR may hold: split the Ticket/);
  assertNothingLeft(t, bare, log);
});

test("a private word in a commit header other than the author and the message (the encoding line) is found in the raw commit object", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  privateWords(t, "bluebird");
  await queue(t);
  workerChanges(t, passingChange);
  t.env.STUB_BOXED_CMD = `echo '// more' >> src/new.ts && git -c i18n.commitEncoding=Bluebird -c user.name=x -c user.email=x@example.invalid commit -qam enc`;
  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - .* commit [0-9a-f]{8} \(identity, headers or message\)/);
  assert.equal(r.stdout.toLowerCase().includes("bluebird"), false);
  assertNothingLeft(t, bare, log);
});

test("git's own output that names a private word is withheld from the Block reason", async () => {
  const t = setup();
  const { bare } = withDelivery(t);
  privateWords(t, "bluebird");
  const hook = join(bare, "hooks", "pre-receive");
  writeFileSync(hook, "#!/bin/sh\necho 'Bluebird refuses this' >&2\nexit 1\n");
  chmodSync(hook, 0o755);
  await queue(t);
  workerChanges(t, passingChange);
  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - the push failed: \(git output withheld: it names a private word\)/);
  assert.equal(r.stdout.toLowerCase().includes("bluebird"), false);
});
