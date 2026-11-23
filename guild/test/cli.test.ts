import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { HOME_ROOT, runGuild } from "./harness.ts";

test("guild --version prints the version and exits 0", async () => {
  const r = await runGuild(["--version"]);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.trim(), "0.1.0");
});

test("guild --help prints usage and exits 0", async () => {
  const r = await runGuild(["--help"]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^Usage: guild /m);
});

test("guild with an unknown command exits 1 and points at --help", async () => {
  const r = await runGuild(["no-such-command"]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /unknown command: no-such-command/);
  assert.match(r.stderr, /guild --help/);
});

test("each file in guild/src/commands is one command, found without a list in cli.ts", async () => {
  const dir = join(HOME_ROOT, "guild/src/commands");
  const files = readdirSync(dir).filter((f) => f.endsWith(".ts")).map((f) => f.slice(0, -3)).sort();
  assert.ok(files.length >= 4, `expected command files in ${dir}`);
  const r = await runGuild(["--help"]);
  assert.equal(r.code, 0, r.stderr);
  const listed = r.stdout
    .split("\n")
    .filter((l) => /^ {2}[a-z]/.test(l))
    .map((l) => l.trim().split(/\s+/)[0]);
  assert.deepEqual(listed, files);
  assert.doesNotMatch(readFileSync(join(HOME_ROOT, "guild/src/cli.ts"), "utf8"), /COMMANDS\s*[:=]\s*\[/);
});
