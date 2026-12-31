import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test, runGuild, tempDir } from "../harness.ts";

test("guild --version prints the version and exits 0", async () => {
  const { version } = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../../package.json"), "utf8")) as { version: string };
  const r = await runGuild(["--version"]);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.trim(), version);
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

/** A commands folder for one test: each entry is a file name and its source. */
function commandsDir(files: Record<string, string>): string {
  const dir = tempDir("guild-commands-");
  for (const [name, source] of Object.entries(files)) writeFileSync(join(dir, name), source);
  return dir;
}

const HELLO = `export default { name: "hello", usage: "hello", summary: "Say hello", run() { console.log("hello from a file"); return 0; } };\n`;

test("a new file in the commands folder is a command, with no list to edit", async () => {
  const env = { GUILD_COMMANDS_DIR: commandsDir({ "hello.ts": HELLO }) };
  const help = await runGuild(["--help"], { env });
  assert.equal(help.code, 0, help.stderr);
  assert.match(help.stdout, /^ {2}hello +Say hello$/m);
  const run = await runGuild(["hello"], { env });
  assert.equal(run.code, 0, run.stderr);
  assert.equal(run.stdout.trim(), "hello from a file");
});

test("a bad command file breaks only itself, and stderr names it", async () => {
  const env = {
    GUILD_COMMANDS_DIR: commandsDir({
      "hello.ts": HELLO,
      "misnamed.ts": `export default { name: "other", usage: "other", summary: "x", run() { return 0; } };\n`,
      "throws.ts": `throw new Error("boom");\n`,
      "types.d.ts": `export type T = string;\n`,
    }),
  };
  const run = await runGuild(["hello"], { env });
  assert.equal(run.code, 0, run.stderr);
  assert.equal(run.stdout.trim(), "hello from a file");
  assert.match(run.stderr, /commands\/misnamed\.ts.*must default-export the Command named "misnamed"/);
  assert.match(run.stderr, /commands\/throws\.ts.*boom/);
  assert.doesNotMatch(run.stderr, /types\.d\.ts/);
  const broken = await runGuild(["misnamed"], { env });
  assert.equal(broken.code, 1);
  assert.match(broken.stderr, /command 'misnamed' failed to load:/);
});

test("guild --help lists every real command, sorted", async () => {
  const r = await runGuild(["--help"]);
  assert.equal(r.code, 0, r.stderr);
  const listed = r.stdout.split("\n").filter((l) => /^ {2}[a-z]/.test(l)).map((l) => l.trim().split(/\s+/)[0]);
  assert.deepEqual(listed, ["adapter", "board", "bridge", "config", "coord", "dispatch", "home-rail", "hook", "init", "peek", "privacy-check", "project", "request", "run", "stats", "sync", "ticket", "today", "tomorrow"]);
  assert.equal(r.stderr, "");
});

test("invoking a broken command file prints its actual load error instead of unknown command", async () => {
  const dir = tempDir("guild-broken-cmd-");
  writeFileSync(join(dir, "broken.ts"), "export default { name: 'wrong', run: () => 0 };\n");
  const r = await runGuild(["broken"], { env: { ...process.env, GUILD_COMMANDS_DIR: dir } });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /command 'broken' failed to load: must default-export the Command named "broken"/);
  assert.doesNotMatch(r.stderr, /unknown command/);
});
