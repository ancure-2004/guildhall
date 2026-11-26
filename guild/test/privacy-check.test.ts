/**
 * The privacy check (ticket 08): `guild privacy-check` refuses staged content
 * holding a word from the Master's private list. Driven in fixture repos.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createFixtureProject, HOME_ROOT, runGuild, tempDir } from "./harness.ts";

/** A private words list file holding `lines`. */
function wordsFile(lines: string[]): string {
  const file = join(tempDir("guild-words-"), "private-words");
  writeFileSync(file, lines.join("\n") + "\n");
  return file;
}

const WORDS = wordsFile(["# clients", "", "Acme Corp", "bluebird"]);

test("a staged file holding a private word or phrase is refused, naming file and line", async () => {
  const project = createFixtureProject();
  project.write("notes.md", "first line\nwe ship for ACME corp next week\n");
  project.git("add", "notes.md");
  const r = await runGuild(["privacy-check"], { cwd: project.dir, env: { GUILD_PRIVATE_WORDS: WORDS } });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /notes\.md:2/);
  assert.match(r.stderr, /AGENTS\.md/);
});

test("only staged content counts, and a word inside a longer word passes", async () => {
  const project = createFixtureProject();
  project.write("notes.md", "bluebirds and acmecorp are fine\n");
  project.git("add", "notes.md");
  project.write("notes.md", "bluebird, unstaged\n");
  const r = await runGuild(["privacy-check"], { cwd: project.dir, env: { GUILD_PRIVATE_WORDS: WORDS } });
  assert.equal(r.code, 0, r.stderr);
});

test("binary staged files are skipped", async () => {
  const project = createFixtureProject();
  writeFileSync(join(project.dir, "blob.bin"), Buffer.from([0, 1, 2, ...Buffer.from(" bluebird ")]));
  project.git("add", "blob.bin");
  const r = await runGuild(["privacy-check"], { cwd: project.dir, env: { GUILD_PRIVATE_WORDS: WORDS } });
  assert.equal(r.code, 0, r.stderr);
});

test("with no list nothing is checked, and stderr says how to start one", async () => {
  const project = createFixtureProject();
  project.write("notes.md", "bluebird\n");
  project.git("add", "notes.md");
  const r = await runGuild(["privacy-check"], { cwd: project.dir, env: { GUILD_PRIVATE_WORDS: join(tempDir("none-"), "missing") } });
  assert.equal(r.code, 0);
  assert.match(r.stderr, /nothing checked/);
});

test("the pre-commit hook runs the privacy check before clearing git's env and before the tests, and the list is gitignored", () => {
  const hook = readFileSync(join(HOME_ROOT, ".githooks/pre-commit"), "utf8");
  const check = hook.indexOf("privacy-check");
  assert.ok(check > 0, "pre-commit runs guild privacy-check");
  assert.ok(check < hook.indexOf("unset"), "before git's env vars are cleared");
  assert.ok(check < hook.indexOf("npm run test:"), "before the tests");
  assert.match(readFileSync(join(HOME_ROOT, ".gitignore"), "utf8"), /^\.private-words$/m);
});
