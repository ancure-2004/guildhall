/**
 * Each boxed step's own HOME, and git forgeries a box can leave (day-4 ticket 14): what a step writes in its HOME is gone for
 * the next one while the cache folder is shared, and a replace ref planted in the shared object store cannot hide an edit from
 * the Gate. Real bwrap and the Runner, against a fixture Project.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { queue, setup } from "../runner-setup.ts";
import { oneAttempt, passingWorker, runBounded } from "../runner-box-helpers.ts";
import { tempDir, test } from "../harness.ts";

test("a Seam test's HOME is a throwaway folder, writable, and the real HOME is empty inside the Box", async () => {
  const t = setup();
  oneAttempt(t);
  const home = mkdtempSync("/var/tmp/guild-escape-home-");
  try {
    writeFileSync(join(home, "planted"), "x\n");
    t.env.HOME = home;
    await queue(t, "H-02", "builder", { seamTests: [`test ! -e '${join(home, "planted")}'`, `test "$HOME" != '${home}'`, 'echo cached > "$HOME/cache-file"'] });
    passingWorker(t);
    const r = await runBounded(t);
    assert.ok(r !== undefined, "guild run ended");
    assert.match(r.stdout, /H-02: held/);
    assert.equal(existsSync(join(home, "cache-file")), false, "the write never reached the real HOME");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("each boxed step gets its own HOME: what a Seam test writes there is gone for the next one and for ./verify, but the Ticket's cache folder named by PIP_CACHE_DIR is shared (npm's is the Project's, read-only in Gate steps)", async () => {
  const t = setup();
  oneAttempt(t);
  t.fixture.write("verify", '#!/bin/sh\ntest ! -e "$HOME/marker" && test ! -e "$HOME/.npmrc" && test -e "$PIP_CACHE_DIR/shared" && test -n "$npm_config_cache" || exit 1\nexit 0\n');
  chmodSync(join(t.fixture.dir, "verify"), 0o755);
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "checking verifier");
  await queue(t, "H-02", "builder", {
    seamTests: ['touch "$HOME/marker" "$HOME/.npmrc" && mkdir -p "$PIP_CACHE_DIR" && touch "$PIP_CACHE_DIR/shared"', 'test ! -e "$HOME/marker"'],
  });
  passingWorker(t);
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended");
  assert.match(r.stdout, /H-02: held/);
});

test("a box that plants a replace ref over the base tree cannot hide an edit to ./verify from the Gate", async () => {
  const t = setup();
  const config = join(tempDir("guild-escape-config-"), "guild.config.json");
  writeFileSync(config, JSON.stringify({ workers: 1, attempts: 2 }));
  t.env.GUILD_CONFIG = config;
  const script = [
    "set -e",
    "echo '# edited' >> verify",
    "T=$(git rev-parse main^{tree})",
    "B=$(git hash-object -w verify)",
    "N=$(git ls-tree $T | sed \"s/^\\([0-9]*\\) blob [0-9a-f]*\\tverify$/\\1 blob $B\\tverify/\" | git mktree)",
    "git replace -f $T $N",
    "exit 1",
  ].join("; ");
  await queue(t, "H-02", "builder", { seamTests: [`sh -c '${script.replace(/'/g, "'\\''")}'`] });
  passingWorker(t);
  const r = await runBounded(t);
  assert.ok(r !== undefined, "guild run ended");
  assert.match(r.stdout, /H-02: attempt 2 failed at allowed files and lint: .*verify/);
});
