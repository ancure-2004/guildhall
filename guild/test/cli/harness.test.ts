/** Contract tests for the shared fixtures later tickets build on. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runSync, test, createFixtureProject, makeDiff, runGuild, stubAdapterWork, tempDir } from "../harness.ts";

function runVerifier(dir: string): number | null {
  return runSync(join(dir, "verify"), [], { cwd: dir }).status;
}

test("a fixture Project is a fresh git repo with one clean base commit", () => {
  const p = createFixtureProject({ files: { "src/app.txt": "hello\n" } });
  assert.equal(p.git("rev-list", "--count", "HEAD"), "1");
  assert.equal(p.git("rev-parse", "HEAD"), p.baseSha);
  assert.equal(p.git("status", "--porcelain"), "");
  assert.equal(readFileSync(join(p.dir, "src/app.txt"), "utf8"), "hello\n");
});

test("each fixture Project is separate", () => {
  const a = createFixtureProject();
  const b = createFixtureProject();
  assert.notEqual(a.dir, b.dir);
});

test("the fixture's fake Verifier exits 0 by default", () => {
  const p = createFixtureProject();
  assert.equal(runVerifier(p.dir), 0);
});

test("the fake Verifier exits with each queued code in turn, then repeats the last", () => {
  const p = createFixtureProject();
  p.setVerifierExits(1, 2, 0);
  assert.deepEqual([runVerifier(p.dir), runVerifier(p.dir), runVerifier(p.dir), runVerifier(p.dir)], [1, 2, 0, 0]);
  assert.equal(p.git("status", "--porcelain"), "", "controlling the Verifier must not dirty the tree");
});

test("the stub Adapter works a Ticket by applying a canned diff and committing it", () => {
  const p = createFixtureProject({ files: { "src/app.txt": "hello\n" } });
  const diff = makeDiff(p, { "src/app.txt": "hello, world\n", "src/new.txt": "new\n" });
  assert.equal(p.git("status", "--porcelain"), "", "makeDiff leaves the tree clean");

  const r = stubAdapterWork(p.dir, diff);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(readFileSync(join(p.dir, "src/app.txt"), "utf8"), "hello, world\n");
  assert.equal(readFileSync(join(p.dir, "src/new.txt"), "utf8"), "new\n");
  assert.equal(p.git("rev-list", "--count", "HEAD"), "2");
  assert.equal(p.git("status", "--porcelain"), "");
});

test("the stub Adapter fails without committing when the diff does not apply", () => {
  const p = createFixtureProject({ files: { "src/app.txt": "hello\n" } });
  const diff = makeDiff(p, { "src/app.txt": "changed\n" });
  p.write("src/app.txt", "conflict\n");
  p.git("commit", "-am", "move base");

  const r = stubAdapterWork(p.dir, diff);
  assert.notEqual(r.code, 0);
  assert.equal(p.git("rev-list", "--count", "HEAD"), "2");
});

test("guild runs with a temp HOME, never the real one", async () => {
  const r = await runGuild(["--version"]);
  assert.equal(r.code, 0);
  assert.notEqual(r.home, process.env.HOME);
});

test("guild can be run from inside a fixture Project", async () => {
  const p = createFixtureProject();
  const r = await runGuild(["--version"], { cwd: p.dir });
  assert.equal(r.code, 0, r.stderr);
});

test("setVerifierExits throws once a Ticket's copy exists, instead of silently not reaching it", () => {
  const p = createFixtureProject();
  const projects = tempDir("guild-copies-");
  p.watchCopies(projects);
  p.setVerifierExits(1);
  mkdirSync(join(projects, "herald--H-02"));
  assert.throws(() => p.setVerifierExits(0), /Ticket's copy exists/);
});
