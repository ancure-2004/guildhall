import { test } from "node:test";
import assert from "node:assert/strict";
import { runGuild } from "./harness.ts";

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
