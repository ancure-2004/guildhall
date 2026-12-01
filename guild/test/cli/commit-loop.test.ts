/**
 * The commit loop (ADR 0009, day-4 ticket 01). The pre-commit hook runs the privacy check on
 * every commit and the quick tests on any commit that is not docs-only; the pre-push hook runs
 * the full suite and refuses the push when it fails. Driven in a fixture repo that uses the
 * Home's real hooks, with stub npm scripts that only record which set they were asked for.
 */
import assert from "node:assert/strict";
import { existsSync, globSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createFixtureProject, HOME_ROOT, runSync, tempDir, test, type FixtureProject } from "../harness.ts";

type Stubs = { failQuick?: boolean; failFull?: boolean };

/**
 * A fixture repo on the Home's hooks; each npm script logs its name, and fails when asked.
 * The hooks run `guild privacy-check` from the repo root, so the fixture links guild in.
 */
function hookFixture(stubs: Stubs = {}, files: Record<string, string> = {}) {
  const logFile = join(tempDir("commit-loop-log-"), "ran");
  const record = (name: string, fail = false) => `echo ${name} >> ${logFile}${fail ? "; exit 1" : ""}`;
  const pkg = {
    name: "fixture",
    private: true,
    scripts: {
      typecheck: record("typecheck"),
      lint: record("lint"),
      "test:quick": record("test:quick", stubs.failQuick),
      "test:full": record("test:full", stubs.failFull),
      test: record("test"),
    },
  };
  const project = createFixtureProject({ files: { ...files, "package.json": JSON.stringify(pkg, null, 2) + "\n" } });
  symlinkSync(join(HOME_ROOT, "guild"), join(project.dir, "guild"), "dir");
  project.git("config", "core.hooksPath", join(HOME_ROOT, ".githooks"));
  const ran = () => (existsSync(logFile) ? readFileSync(logFile, "utf8").split("\n").filter(Boolean) : []);
  return { project, ran };
}

/** WORDS: a private list holding "bluebird", for the refusal cases. NO_WORDS: a path with no file, so nothing is checked. */
const WORDS = (() => {
  const file = join(tempDir("commit-loop-words-"), "private-words");
  writeFileSync(file, "bluebird\n");
  return file;
})();
const NO_WORDS = join(tempDir("commit-loop-none-"), "missing");

function commit(project: FixtureProject, files: Record<string, string>, env: Record<string, string> = {}) {
  for (const [path, content] of Object.entries(files)) project.write(path, content);
  project.git("add", ...Object.keys(files));
  return project.tryGit(["commit", "-q", "-m", "change"], { GUILD_PRIVATE_WORDS: NO_WORDS, ...env });
}

test("a commit staging only docs/ and top-level Markdown runs the privacy check and no tests", () => {
  const { project, ran } = hookFixture();
  const r = commit(project, { "docs/notes.md": "a note\n", "README.md": "hello\n" });
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(ran(), []);
});

test("Markdown that the code reads (roles, playbooks, skills) and nested Markdown is not docs: the quick set runs", () => {
  for (const path of ["roles/chief/chief.md", "playbooks/feature.md", "skills/notes.md", "checks/notes.md"]) {
    const { project, ran } = hookFixture();
    const r = commit(project, { [path]: "text\n" });
    assert.equal(r.code, 0, `${path}: ${r.stderr}`);
    assert.deepEqual(ran(), ["test:quick"], path);
  }
});

test("AGENTS.md and CLAUDE.md are not docs: a Check reads them, so the quick set runs", () => {
  for (const path of ["AGENTS.md", "CLAUDE.md"]) {
    const { project, ran } = hookFixture();
    const r = commit(project, { [path]: "text\n" });
    assert.equal(r.code, 0, `${path}: ${r.stderr}`);
    assert.deepEqual(ran(), ["test:quick"], path);
  }
});

test("a rename from code into docs/ is still code and runs the quick set", () => {
  const { project, ran } = hookFixture({}, { "src/app.ts": "export const x = 1;\n" });
  mkdirSync(join(project.dir, "docs"));
  project.git("mv", "src/app.ts", "docs/app.md");
  const r = project.tryGit(["commit", "-q", "-m", "move"], { GUILD_PRIVATE_WORDS: NO_WORDS });
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(ran(), ["test:quick"]);
});

test("a commit staging code runs the quick set and never the full suite", () => {
  const { project, ran } = hookFixture();
  const r = commit(project, { "src/app.ts": "export const x = 1;\n" });
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(ran(), ["test:quick"]);
});

test("a failing quick set blocks the commit", () => {
  const { project, ran } = hookFixture({ failQuick: true });
  const r = commit(project, { "src/app.ts": "export const x = 1;\n" });
  assert.notEqual(r.code, 0);
  assert.deepEqual(ran(), ["test:quick"]);
});

test("a private word blocks a commit before any test runs, docs or code alike", () => {
  const cases: Array<Record<string, string>> = [{ "docs/notes.md": "bluebird\n" }, { "src/app.ts": "// bluebird\n" }];
  for (const files of cases) {
    const { project, ran } = hookFixture();
    const r = commit(project, files, { GUILD_PRIVATE_WORDS: WORDS });
    assert.notEqual(r.code, 0, Object.keys(files)[0]);
    assert.deepEqual(ran(), [], Object.keys(files)[0]);
  }
});

/** A fixture with one docs commit and a bare remote, ready to push. */
function pushFixture(stubs: Stubs) {
  const { project, ran } = hookFixture(stubs);
  const remote = join(tempDir("commit-loop-remote-"), "remote.git");
  project.tryGit(["init", "-q", "--bare", remote]);
  project.git("remote", "add", "origin", remote);
  const committed = commit(project, { "docs/notes.md": "a note\n" });
  assert.equal(committed.code, 0, committed.stderr);
  const remoteRefs = () => project.tryGit(["ls-remote", remote]).stdout;
  return { project, ran, remoteRefs };
}

test("a push is refused when the full suite fails, and nothing reaches the remote", () => {
  const { project, ran, remoteRefs } = pushFixture({ failFull: true });
  const r = project.tryGit(["push", "-q", "origin", "main"]);
  assert.notEqual(r.code, 0);
  assert.deepEqual(ran(), ["test:full"]);
  assert.equal(remoteRefs(), "");
});

test("a push that passes the full suite goes through", () => {
  const { project, ran, remoteRefs } = pushFixture({});
  const r = project.tryGit(["push", "-q", "origin", "main"]);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(ran(), ["test:full"]);
  assert.match(remoteRefs(), /refs\/heads\/main/);
});

/** The files a shell command prints, one per line, run in `cwd`; a failing command throws, never an empty list. */
function listFiles(cwd: string, command: string): string[] {
  const r = runSync("sh", ["-c", command], { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, `${command} failed: ${r.stderr}`);
  return r.stdout.split("\n").filter(Boolean).sort();
}

test("a quick-list command that fails throws instead of listing nothing", () => {
  const dir = createFixtureProject({});
  assert.throws(() => listFiles(dir.dir, "exit 3"), /exit 3 failed/);
});

test("the quick list finds nested tests, leaves out runner* and rail-* by name, and is the full set minus those", () => {
  const pkg = JSON.parse(readFileSync(join(HOME_ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> };
  const listCommand = pkg.scripts["test:quick:files"];
  const tree = createFixtureProject({
    files: {
      "guild/test/a.test.ts": "",
      "guild/test/nested/deep.test.ts": "",
      "guild/test/runner-x.test.ts": "",
      "guild/test/runner.test.ts": "",
      "guild/test/rail-y.test.ts": "",
      "guild/test/runner-setup.ts": "",
      "checks/c.test.ts": "",
      "checks/sub/d.test.ts": "",
    },
  });
  assert.deepEqual(listFiles(tree.dir, listCommand), [
    "checks/c.test.ts",
    "checks/sub/d.test.ts",
    "guild/test/a.test.ts",
    "guild/test/nested/deep.test.ts",
  ]);
  const full = globSync(["guild/test/**/*.test.ts", "checks/**/*.test.ts"], { cwd: HOME_ROOT }).sort();
  const quick = listFiles(HOME_ROOT, listCommand);
  assert.ok(quick.length > 0);
  assert.deepEqual(quick, full.filter((f) => !/(^|\/)(runner|rail-)[^/]*$/.test(f)));
});
