/**
 * The Gate re-runs the Project's setup before ./verify (day-5 ticket 02): a Worker (or its Seam test) can change what ./setup
 * installed from the shell, and the Gate's change list ignores gitignored folders, so ./verify must not run on those tools.
 * The installed tools in these tests are files in the gitignored `tools/` folder. Real bwrap and the Runner, against a fixture Project.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { endedWithin, passingChange, queue, runner, setup, outcomes, type Run } from "../runner-setup.ts";
import { makeDiff, startGuild, tempDir, test, type GuildResult } from "../harness.ts";

/** One Worker, one Attempt, and a Worker that changes src/new.ts like any passing Ticket. */
function oneAttempt(t: Run, attempts = 1): void {
  const file = join(tempDir("guild-gate-setup-config-"), "guild.config.json");
  writeFileSync(file, JSON.stringify({ workers: 1, attempts }));
  t.env.GUILD_CONFIG = file;
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, passingChange));
}

/** Commit executable files (name to body) to the fixture's main, with `tools/` ignored. */
function commitProject(t: Run, files: Record<string, string>): void {
  t.fixture.write(".gitignore", "tools/\n");
  for (const [name, body] of Object.entries(files)) {
    t.fixture.write(name, body);
    chmodSync(join(t.fixture.dir, name), 0o755);
  }
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "project with installed tools");
}

/** A ./setup that installs the tool: tools/lint says "real" (it overwrites, as a package install would), then `extra`. */
const installs = (extra = ""): string => `#!/bin/sh\nmkdir -p tools\necho real > tools/lint\n${extra}`;

/** A ./verify that passes only when the installed tool says what `want` says. */
const verifyWants = (want: string): string => `#!/bin/sh\ncd "$(dirname "$0")" || exit 2\ngrep -q ${want} tools/lint\n`;

/** A guild run stopped after 60 s if it has not ended (a hang is a failed test, not a stuck suite). */
async function runBounded(t: Run): Promise<GuildResult | undefined> {
  const run = startGuild(["run"], { env: t.env });
  const r = await endedWithin(run.result, 60_000);
  if (r === undefined) run.child.kill("SIGKILL");
  return r;
}

test("a Worker that overwrites an installed tool from the shell does not reach ./verify: the Gate re-ran setup, so the Verifier fails", async () => {
  const t = setup();
  oneAttempt(t);
  commitProject(t, { setup: installs(), verify: verifyWants("tampered") });
  t.env.STUB_BOXED_CMD = "echo tampered > tools/lint";
  await queue(t);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: attempt 1 failed at Verifier: exit 1/);
  assert.equal(outcomes(t)[0].state, "blocked");
});

test("a file a Worker planted among the installed tools is removed before ./verify, though setup never writes it", async () => {
  const t = setup();
  oneAttempt(t);
  commitProject(t, { setup: installs(), verify: `#!/bin/sh\ncd "$(dirname "$0")" || exit 2\ntest ! -e tools/plug\n` });
  t.env.STUB_BOXED_CMD = "echo plug > tools/plug";
  await queue(t);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held - /, r.stdout);
});

test("a Seam test that rewrites an installed tool does not reach ./verify either (the re-run comes right before it)", async () => {
  const t = setup();
  oneAttempt(t);
  commitProject(t, { setup: installs(), verify: verifyWants("tampered") });
  await queue(t, "H-02", "builder", { seamTests: ["echo tampered > tools/lint"] });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: attempt 1 failed at Verifier: exit 1/);
});

test("an honest Worker still passes: the re-run puts the same tools back and the Ticket is held", async () => {
  const t = setup();
  oneAttempt(t);
  commitProject(t, { setup: installs(), verify: verifyWants("real") });
  await queue(t);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held - /, r.stdout);
});

test("a re-run of setup that fails Blocks the Ticket with its last output lines and no further Attempt", async () => {
  const t = setup();
  oneAttempt(t, 3);
  const second = 'if [ -e .git/setup-ran ]; then echo "second run broke" >&2; exit 3; fi\ntouch .git/setup-ran\n';
  commitProject(t, { setup: installs(second), verify: verifyWants("real") });
  await queue(t);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - project setup failed before .\/verify: .\/setup exit 3: second run broke/);
  const lines = outcomes(t);
  assert.equal(lines[0].attempts, 1, "no further Attempt");
  assert.equal(lines[0].state, "blocked");
});

test("a re-run of setup that hangs is stopped at the Gate timeout and Blocks the Ticket", async () => {
  const t = setup();
  oneAttempt(t, 3);
  const second = 'if [ -e .git/setup-ran ]; then echo "waiting"; sleep 30; fi\ntouch .git/setup-ran\n';
  commitProject(t, { setup: installs(second), verify: verifyWants("real") });
  t.env.GUILD_GATE_STEP_TIMEOUT_MS = "1500";
  await queue(t);

  const r = await runBounded(t);
  assert.ok(r !== undefined, "the run ended");
  assert.match(r.stdout, /H-02: blocked - project setup failed before .\/verify: .\/setup timed out after 1500 ms: waiting/);
  assert.equal(outcomes(t)[0].attempts, 1);
});

test("a Project with no ./setup and no fallback is unchanged: nothing is removed, ./verify runs as before", async () => {
  const t = setup();
  oneAttempt(t);
  commitProject(t, { verify: verifyWants("tampered") });
  t.env.STUB_BOXED_CMD = "mkdir -p tools && echo tampered > tools/lint";
  await queue(t);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held - /, r.stdout);
  assert.equal(existsSync(join(t.projects, "herald--H-02", "tools", "lint")), true, "the Worker's ignored file is still there");
});

/** A lint command that runs the installed tool `tools/linter` on each changed file. */
const LINT_WITH_TOOL = JSON.stringify({ command: ["sh", "tools/linter", "{file}"] });

/** A ./setup that installs a linter flagging every file it is given. */
const installsLinter = '#!/bin/sh\nmkdir -p tools\nprintf \'#!/bin/sh\\necho "$1:1: real finding"\\nexit 1\\n\' > tools/linter\n';

test("a Worker that replaces the installed linter with one that says nothing still fails lint: setup is re-run before the lint check", async () => {
  const t = setup();
  oneAttempt(t);
  commitProject(t, { setup: installsLinter, "checks/lint.json": LINT_WITH_TOOL });
  t.env.STUB_BOXED_CMD = "printf '#!/bin/sh\\nexit 0\\n' > tools/linter";
  await queue(t);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: attempt 1 failed at allowed files and lint/);
});

test("a Seam test that rewrites ./verify Blocks the Ticket naming it (any change the Seam steps made to a tracked file does)", async () => {
  const t = setup();
  oneAttempt(t);
  commitProject(t, { setup: installs(), verify: verifyWants("real") });
  await queue(t, "H-02", "builder", { seamTests: ["printf '#!/bin/sh\\nexit 0\\n' > verify"] });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - a Seam step changed the Ticket.s files: verify/);
});

test("a Seam test that rewrites ./setup to plant a tool Blocks the Ticket naming it: the check comes before the script runs", async () => {
  const t = setup();
  oneAttempt(t);
  commitProject(t, { setup: installs(), verify: verifyWants("tampered") });
  await queue(t, "H-02", "builder", { seamTests: ["printf '#!/bin/sh\\nmkdir -p tools\\necho tampered > tools/lint\\n' > setup"] });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - a Seam step changed the Ticket.s files: setup/);
});

test("a Seam test cannot write into the Project's shared npm cache, so setup does not see a poison file there", async () => {
  const t = setup();
  oneAttempt(t);
  commitProject(t, { setup: installs('mkdir -p "$npm_config_cache"\nif [ -e "$npm_config_cache/poison" ]; then echo "poisoned cache" >&2; exit 4; fi\n'), verify: verifyWants("real") });
  await queue(t, "H-02", "builder", { seamTests: ['if touch "$npm_config_cache/poison" 2>/dev/null; then echo wrote > "$npm_config_cache/wrote"; fi'] });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held - /, r.stdout);
  assert.equal(existsSync(join(t.state, "caches", "herald", "npm", "poison")), false, "no poison in the shared cache");
  assert.equal(existsSync(join(t.state, "caches", "herald", "npm", "wrote")), false, "the Seam test's write was refused");
});

test("a Gate re-setup that fails with the read-only npm cache runs once more with the Ticket's own writable npm cache, and passes", async () => {
  const t = setup();
  oneAttempt(t);
  const needsWritable = 'mkdir -p "$npm_config_cache" 2>/dev/null\nif [ ! -w "$npm_config_cache" ]; then echo "cache is read-only" >&2; exit 5; fi\n';
  commitProject(t, { setup: installs(needsWritable), verify: verifyWants("real") });
  await queue(t);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/, r.stdout);
  assert.match(r.stdout, /ran it again with the Ticket's own npm cache/);
});

test("more ignored files than the cap Blocks the Ticket rather than clearing them", async () => {
  const t = setup();
  oneAttempt(t);
  commitProject(t, { setup: installs(), verify: verifyWants("real") });
  t.env.GUILD_IGNORED_FILES_CAP = "3";
  t.env.STUB_BOXED_CMD = "for n in 1 2 3 4 5; do echo x > tools/f$n; done";
  await queue(t);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - .*too many ignored files to clear/);
});

test("a visual: yes Ticket's before run installs its own tools in the base checkout, whatever the Worker did to the Ticket's copy", async () => {
  const t = setup();
  oneAttempt(t);
  const shot = 'printf \'\\211PNG\\r\\n\\032\\n\' > "$VERIFY_EVIDENCE_DIR/login.png"\n';
  const verify = `#!/bin/sh\ncd "$(dirname "$0")" || exit 2\nmkdir -p "$VERIFY_EVIDENCE_DIR"\ncp tools/lint "$VERIFY_EVIDENCE_DIR/tool.txt"\n${shot}grep -q real tools/lint\n`;
  commitProject(t, { setup: installs(), verify });
  t.env.STUB_BOXED_CMD = "echo tampered > tools/lint";
  await queue(t, "H-02", "builder", { visual: true });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
  assert.equal(readFileSync(join(t.evidence, "H-02", "attempt-1", "before", "tool.txt"), "utf8").trim(), "real");
});

test("a Seam test that swaps ./verify for a link to a file the Role may edit Blocks the Ticket: a link is never judged by where it points", async () => {
  const t = setup();
  oneAttempt(t);
  commitProject(t, { setup: installs(), verify: verifyWants("real") });
  await queue(t, "H-02", "builder", { seamTests: ["rm verify && ln -s src/a.ts verify"] });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - a Seam step changed the Ticket.s files: verify/);
});

test("a Seam test that edits a tracked file ./setup reads (a lockfile) Blocks the Ticket before setup runs again", async () => {
  const t = setup();
  oneAttempt(t);
  const reads = 'if grep -q hook deps.txt; then echo tampered > tools/lint; fi\n';
  commitProject(t, { setup: installs(reads), verify: verifyWants("tampered"), "deps.txt": "pinned\n" });
  await queue(t, "H-02", "builder", { seamTests: ["echo hook >> deps.txt"] });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - a Seam step changed the Ticket's files: deps\.txt/);
});

test("a pip cache folder a Seam test made unreadable does not stop the Gate from emptying the cache", async () => {
  const t = setup();
  oneAttempt(t);
  commitProject(t, { setup: installs(), verify: verifyWants("real") });
  await queue(t, "H-02", "builder", { seamTests: ['mkdir -p "$PIP_CACHE_DIR/locked/in" && touch "$PIP_CACHE_DIR/locked/in/f" && chmod 000 "$PIP_CACHE_DIR/locked"'] });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held - /, r.stdout);
});
