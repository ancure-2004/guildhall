import assert from "node:assert/strict";
import { chmodSync, existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeDiff, startProcess, tempDir, test } from "../harness.ts";
import { outcomes, plantLock, queue, runner, setup, type Run } from "../runner-setup.ts";

function withFakeBwrap(t: Run): void {
  const bin = tempDir("fake-bwrap-");
  const bwrap = join(bin, "bwrap");
  writeFileSync(
    bwrap,
    `#!/bin/sh
while :; do
  case "$1" in
    --ro-bind|--bind|--ro-bind-try|--bind-try) shift 3 ;;
    --dev|--proc|--tmpfs|--setenv|--dir) shift 2 ;;
    --chdir) cd "$2" || exit 2; shift 2 ;;
    --die-with-parent|--unshare-*|--new-session|--clearenv) shift ;;
    --) shift; break ;;
    *) break ;;
  esac
done
exec "$@"
`,
  );
  chmodSync(bwrap, 0o755);
  t.env.GUILD_BWRAP = bwrap;
}

function appOnBase(t: Run): void {
  t.fixture.write("src/app.txt", "old\n");
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "app is old");
}

function attemptChanges(t: Run, n: number, files: Record<string, string>, id = "H-02"): void {
  writeFileSync(join(t.diffs, `${id}.attempt-${n}.diff`), makeDiff(t.fixture, files));
}

function reportOf(envDir: string, n: number): string {
  return readFileSync(join(envDir, `H-02.attempt-${n}.report.md`), "utf8");
}

test("redOnBase returns blocked on exit 127 and exit 2, and passes on exit 1", async () => {
  {
    const t = setup();
    withFakeBwrap(t);
    appOnBase(t);
    await queue(t, "H-02", "builder", { redOnBase: true, seamTests: ["sh tests/check.sh"] });
    attemptChanges(t, 1, {
      "tests/check.sh": "if grep -qx fixed src/app.txt; then exit 0; fi\nnonexistent_cmd_127\n",
      "src/app.txt": "fixed\n",
    });
    t.fixture.setVerifierExits(0);

    const r = await runner(t);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /H-02: blocked -/);
    assert.equal(outcomes(t)[0].state, "blocked");
  }

  {
    const t = setup();
    withFakeBwrap(t);
    appOnBase(t);
    await queue(t, "H-02", "builder", { redOnBase: true, seamTests: ["sh tests/check.sh"] });
    attemptChanges(t, 1, {
      "tests/check.sh": "if grep -qx fixed src/app.txt; then exit 0; fi\nexit 2\n",
      "src/app.txt": "fixed\n",
    });
    t.fixture.setVerifierExits(0);

    const r = await runner(t);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /H-02: blocked -/);
    assert.equal(outcomes(t)[0].state, "blocked");
  }

  {
    const t = setup();
    withFakeBwrap(t);
    appOnBase(t);
    await queue(t, "H-02", "builder", { redOnBase: true, seamTests: ["sh tests/check.sh"] });
    attemptChanges(t, 1, {
      "tests/check.sh": "grep -qx fixed src/app.txt\n",
      "src/app.txt": "fixed\n",
    });
    t.fixture.setVerifierExits(0);

    const r = await runner(t);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /H-02: held -/);
    assert.equal(outcomes(t)[0].state, "held");
  }
});

test("missing ./verify fails immediately before judgeSeams", async () => {
  const t = setup();
  withFakeBwrap(t);
  appOnBase(t);
  unlinkSync(join(t.fixture.dir, "verify"));
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "remove verify");

  await queue(t, "H-02", "builder", { redOnBase: true, seamTests: ["sh tests/check.sh"] });
  attemptChanges(t, 1, { "tests/check.sh": "echo SEAM_RAN; exit 1\n" });

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - the Project has no \.\/verify/);
  assert.doesNotMatch(r.stdout, /Seam tests/);
});

test("enterVerifierQueue respects GUILD_QUEUE_TIMEOUT_MS and returns blocked", async () => {
  const t = setup();
  withFakeBwrap(t);
  await queue(t);
  const holder = startProcess(process.execPath, ["-e", "setTimeout(() => {}, 300000)", "guild"]);
  plantLock(t, { pid: holder.pid ?? 0, ticket: "H-01", since: new Date().toISOString() });
  t.env.GUILD_QUEUE_TIMEOUT_MS = "500";
  try {
    const r = await runner(t);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /H-02: blocked -.*queue.*timeout/i);
    assert.equal(outcomes(t)[0].state, "blocked");
  } finally {
    holder.kill("SIGKILL");
  }
});

test("gateReport dynamically extends fence length when output contains triple backticks", async () => {
  const t = setup();
  withFakeBwrap(t);
  appOnBase(t);
  await queue(t, "H-02", "builder", { seamTests: ["sh tests/check.sh"] });
  attemptChanges(t, 1, {
    "tests/check.sh": 'echo "before"\necho \'```js\'\necho "code"\necho \'```\'\necho "after"\nexit 1\n',
  });
  t.fixture.setVerifierExits(0);
  const envDir = tempDir("guild-envs-");
  t.env.STUB_ENV_DIR = envDir;

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const report = reportOf(envDir, 2);
  assert.ok(existsSync(join(envDir, "H-02.attempt-2.report.md")));
  assert.match(report, /````\n[\s\S]*```js[\s\S]*````/);
});

test("redOnBase certifies exit 2 on base when ModuleNotFoundError names a newly added Python module", async () => {
  const t = setup();
  withFakeBwrap(t);
  appOnBase(t);
  await queue(t, "H-02", "builder", { redOnBase: true, seamTests: ["sh tests/check.sh"] });
  attemptChanges(t, 1, {
    "tests/check.sh": "if [ -f backend/app/llm/client.py ]; then exit 0; fi\necho \"ModuleNotFoundError: No module named 'app.llm'\" >&2\nexit 2\n",
    "backend/app/llm/client.py": "class LLMClient: pass\n",
  });
  t.fixture.setVerifierExits(0);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /H-02: blocked -/);
});

test("redOnBase still refuses exit 2 on base when SyntaxError is present", async () => {
  const t = setup();
  withFakeBwrap(t);
  appOnBase(t);
  await queue(t, "H-02", "builder", { redOnBase: true, seamTests: ["sh tests/check.sh"] });
  attemptChanges(t, 1, {
    "tests/check.sh": "if [ -f backend/app/llm/client.py ]; then exit 0; fi\necho \"SyntaxError: invalid syntax\" >&2\nexit 2\n",
    "backend/app/llm/client.py": "class LLMClient: pass\n",
  });
  t.fixture.setVerifierExits(0);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked -/);
});
