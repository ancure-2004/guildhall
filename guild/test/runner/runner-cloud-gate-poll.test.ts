/**
 * Cloud Gate polling loop, PR comment posting, and `--resume` retry tests (Step 4.2, Spec 0011).
 * Drives guild/src/runner/ci-watch.ts --poll-cloud-gate against a fake `gh` binary on PATH,
 * a fixture Project clone copy, and the stub Adapter (STUB_REVIEW_FILE / STUB_ENV_DIR).
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createFixtureProject, runSync, stubAdapterCommand, tempDir, test } from "../harness.ts";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");
const CI_WATCH_CLI = join(REPO_ROOT, "guild/src/runner/ci-watch.ts");
const PR_URL = "https://github.com/ancure-2004/demo/pull/42";

type CloudGateAction = {
  kind: "pending" | "skipped" | "infra-error" | "resume-worker" | "approved" | "blocked";
  reason?: string;
  retriesUsed?: number;
  maxRetries?: number;
  conversationId?: string;
  prompt?: string;
  commentPosted?: boolean;
  evidencePack?: string;
};

type Fixture = {
  root: string;
  state: string;
  envDir: string;
  commentLog: string;
  projectDir: string;
  copyDir: string;
  base: string;
  ticketFile: string;
  env: NodeJS.ProcessEnv;
};

function makeFakeGh(root: string, opts: { sha: string; runId: string; report: Record<string, unknown>; commentLog: string }): string {
  const binDir = join(root, "bin");
  mkdirSync(binDir, { recursive: true });
  const reportJson = join(root, "fake-gate-report.json");
  writeFileSync(reportJson, JSON.stringify(opts.report, null, 2));
  const rollup = JSON.stringify({
    headRefOid: opts.sha,
    headRefName: "feat/demo",
    statusCheckRollup: [
      {
        name: "cloud-gate",
        status: "COMPLETED",
        conclusion: opts.report.exitCode === 0 ? "SUCCESS" : "FAILURE",
        detailsUrl: `https://github.com/ancure-2004/demo/actions/runs/${opts.runId}`,
      },
    ],
  });
  const ghPath = join(binDir, "gh");
  writeFileSync(
    ghPath,
    [
      "#!/usr/bin/env bash",
      "set -euo pipefail",
      'if [ "$1" = "pr" ] && [ "$2" = "view" ]; then',
      `  cat <<'EOF'\n${rollup}\nEOF`,
      "  exit 0",
      "fi",
      'if [ "$1" = "run" ] && [ "$2" = "download" ]; then',
      '  dest=""',
      '  while [ $# -gt 0 ]; do',
      '    if [ "$1" = "--dir" ]; then dest="$2"; shift 2; else shift; fi',
      "  done",
      '  mkdir -p "$dest"',
      `  cp "${reportJson}" "$dest/gate-report.json"`,
      "  exit 0",
      "fi",
      'if [ "$1" = "pr" ] && [ "$2" = "comment" ]; then',
      `  cat >> "${opts.commentLog}"`,
      "  exit 0",
      "fi",
      'echo "unexpected gh args: $*" >&2',
      "exit 1",
    ].join("\n") + "\n",
  );
  chmodSync(ghPath, 0o755);
  return binDir;
}

function makeFixture(opts: {
  sha?: string;
  runId?: string;
  report: Record<string, unknown>;
  reviewText?: string;
  initialFixCount?: number;
}): Fixture {
  const root = tempDir("cloud-gate-poll-");
  const state = join(root, "state");
  const envDir = join(root, "envs");
  const copyDir = join(root, "copy");
  const ticketFile = join(root, "T-1.md");
  const commentLog = join(root, "pr-comments.md");
  mkdirSync(state, { recursive: true });
  mkdirSync(envDir, { recursive: true });

  const fixture = createFixtureProject({ files: { "src/a.ts": "export const a = 1;\n" } });
  const base = fixture.git("rev-parse", "HEAD");
  fixture.git("clone", "--quiet", fixture.dir, copyDir);
  writeFileSync(join(copyDir, "src/new.ts"), "export const n = 2;\n");
  writeFileSync(ticketFile, "---\nproject: herald\nkind: build\ndoor: two-way\n---\n# T-1: Sample\n");

  if (opts.initialFixCount !== undefined) {
    writeFileSync(join(state, "ci-watch.json"), JSON.stringify({ [PR_URL]: { fixCount: opts.initialFixCount } }));
  }

  const binDir = makeFakeGh(root, {
    sha: opts.sha ?? "sha-1111",
    runId: opts.runId ?? "999001",
    report: opts.report,
    commentLog,
  });

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${binDir}:${process.env.PATH ?? ""}`,
    GUILD_STATE: state,
    GUILD_HOME: root,
    GUILD_NOTIFY: "/bin/true",
    STUB_ENV_DIR: envDir,
  };
  if (opts.reviewText !== undefined) {
    const reviewFile = join(root, "review.txt");
    writeFileSync(reviewFile, opts.reviewText);
    env.STUB_REVIEW_FILE = reviewFile;
  }
  return { root, state, envDir, commentLog, projectDir: fixture.dir, copyDir, base, ticketFile, env };
}

function runPoll(f: Fixture, conversationId?: string): CloudGateAction {
  const args = [
    CI_WATCH_CLI,
    "--poll-cloud-gate",
    "--ticket",
    "T-1",
    "--pr",
    PR_URL,
    "--ticket-file",
    f.ticketFile,
    "--project-dir",
    f.projectDir,
    "--copy",
    f.copyDir,
    "--base",
    f.base,
    "--adapter",
    stubAdapterCommand(),
    "--adapter-name",
    "agy",
  ];
  if (conversationId) args.push("--conversation-id", conversationId);
  const r = runSync(process.execPath, args, { cwd: REPO_ROOT, env: f.env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return JSON.parse(r.stdout.trim()) as CloudGateAction;
}

test("cloud gate exit 1 skips Reviewer and returns resume-worker with retry count 1", () => {
  const f = makeFixture({
    report: {
      schemaVersion: 1,
      exitCode: 1,
      status: "fail",
      verifyCmd: "./verify",
      durationMs: 500,
      screenshots: [],
      failures: [{ check: "typecheck", file: "src/a.ts", line: 1, reason: "TS2322: mismatch" }],
    },
  });

  const action = runPoll(f, "conv-abc-123");
  assert.equal(action.kind, "resume-worker");
  assert.equal(action.reason, "gate-failed");
  assert.equal(action.retriesUsed, 1);
  assert.equal(action.conversationId, "conv-abc-123");
  assert.match(action.prompt ?? "", /TS2322: mismatch/);
  assert.equal(existsSync(join(f.envDir, "T-1.review-1.json")), false);
});

test("cloud gate exit 2 returns infra-error and does not burn a retry", () => {
  const f = makeFixture({
    report: {
      schemaVersion: 1,
      exitCode: 2,
      status: "infra",
      verifyCmd: "./verify",
      durationMs: 100,
      screenshots: [],
      failures: [{ check: "infra", reason: "runner timeout" }],
    },
  });

  const action = runPoll(f, "conv-abc-123");
  assert.equal(action.kind, "infra-error");
  assert.equal(action.retriesUsed, 0);
  assert.equal(existsSync(join(f.envDir, "T-1.review-1.json")), false);

  const watchState = JSON.parse(readFileSync(join(f.state, "ci-watch.json"), "utf8")) as Record<string, { lastHandledInfraSha?: string; fixCount: number }>;
  assert.equal(watchState[PR_URL]?.lastHandledInfraSha, "sha-1111");
  assert.equal(watchState[PR_URL]?.fixCount, 0);

  const second = runPoll(f, "conv-abc-123");
  assert.equal(second.kind, "skipped");
  assert.equal(second.reason, "commit already handled");
});

test("cloud gate exit 1 blocks after max 2 auto-fix retries", () => {
  const f = makeFixture({
    sha: "sha-3333",
    initialFixCount: 2,
    report: {
      schemaVersion: 1,
      exitCode: 1,
      status: "fail",
      verifyCmd: "./verify",
      durationMs: 400,
      screenshots: [],
      failures: [{ check: "tests", reason: "still failing" }],
    },
  });

  const action = runPoll(f, "conv-abc-123");
  assert.equal(action.kind, "blocked");
  assert.equal(action.retriesUsed, 2);
  assert.equal(existsSync(join(f.envDir, "T-1.review-1.json")), false);
});

test("cloud gate exit 0 + Reviewer APPROVE posts unified Evidence Pack comment", () => {
  const f = makeFixture({
    report: {
      schemaVersion: 1,
      exitCode: 0,
      status: "pass",
      verifyCmd: "./verify",
      durationMs: 1200,
      commit: "abc1234",
      screenshots: ["evidence/home.png"],
      failures: [],
    },
    reviewText: [
      "MUST-FIX",
      "- none",
      "SUGGESTIONS",
      "- none",
      "MERGE DANGER",
      "door: two-way",
      "blast radius: low",
      "could break: none",
      "safe because: tests pass",
      "CHECK IDEAS",
      "- none",
    ].join("\n"),
  });

  const action = runPoll(f, "conv-abc-123");
  assert.equal(action.kind, "approved");
  assert.equal(action.commentPosted, true);
  const posted = readFileSync(f.commentLog, "utf8");
  assert.match(posted, /## Guildhall Evidence Pack/);
  assert.match(posted, /PASSED \(exit 0/);
  assert.match(posted, /APPROVED/);
});

test("cloud gate exit 0 + Reviewer must-fix posts bullet comment and returns resume-worker", () => {
  const f = makeFixture({
    report: {
      schemaVersion: 1,
      exitCode: 0,
      status: "pass",
      verifyCmd: "./verify",
      durationMs: 900,
      screenshots: [],
      failures: [],
    },
    reviewText: [
      "MUST-FIX",
      "- [spec] src/new.ts:1 | missing guard | add null check",
      "SUGGESTIONS",
      "- none",
      "MERGE DANGER",
      "door: two-way",
      "blast radius: low",
      "could break: null input",
      "safe because: isolated helper",
      "CHECK IDEAS",
      "- none",
    ].join("\n"),
  });

  const action = runPoll(f, "conv-abc-123");
  assert.equal(action.kind, "resume-worker");
  assert.equal(action.reason, "must-fix");
  assert.equal(action.retriesUsed, 1);
  assert.equal(action.commentPosted, true);
  assert.match(action.prompt ?? "", /add null check/);
  const posted = readFileSync(f.commentLog, "utf8");
  assert.match(posted, /## Reviewer Must-Fix/);
  assert.match(posted, /F1:.*add null check/);
  const watchState = JSON.parse(readFileSync(join(f.state, "ci-watch.json"), "utf8")) as Record<string, { reviewedSince?: string; priorMustFix?: string[] }>;
  assert.ok(watchState[PR_URL]?.reviewedSince, "saves reviewedSince");
  assert.match(watchState[PR_URL]?.priorMustFix?.[0] ?? "", /^F1:.*add null check/);
});

test("universal normal GitHub CI (no guild-gate-report) handles green, infra timeout, and code failure", () => {
  const makeNormalCiGh = (root: string, rollup: Record<string, unknown>, commentLog: string, failedLog = "FAIL test.ts: assertion failed"): string => {
    const binDir = join(root, "bin-normal");
    mkdirSync(binDir, { recursive: true });
    const ghPath = join(binDir, "gh");
    writeFileSync(
      ghPath,
      [
        "#!/usr/bin/env bash",
        "set -euo pipefail",
        'if [ "$1" = "pr" ] && [ "$2" = "view" ]; then',
        `  cat <<'EOF'\n${JSON.stringify(rollup)}\nEOF`,
        "  exit 0",
        "fi",
        'if [ "$1" = "run" ] && [ "$2" = "download" ]; then',
        '  echo "artifact not found" >&2',
        "  exit 1",
        "fi",
        'if [ "$1" = "run" ] && [ "$2" = "view" ] && [[ "$*" == *"--json jobs"* ]]; then',
        '  echo \'{"jobs":[{"conclusion":"failure","steps":[{"name":"Run tests","conclusion":"failure"}]}]}\'',
        "  exit 0",
        "fi",
        'if [ "$1" = "run" ] && [ "$2" = "view" ] && [[ "$*" == *"--log-failed"* ]]; then',
        `  echo "${failedLog}"`,
        "  exit 0",
        "fi",
        'if [ "$1" = "pr" ] && [ "$2" = "comment" ]; then',
        `  cat >> "${commentLog}"`,
        "  exit 0",
        "fi",
        'echo "unexpected gh args: $*" >&2',
        "exit 1",
      ].join("\n") + "\n",
    );
    chmodSync(ghPath, 0o755);
    return binDir;
  };

  const fInfra = makeFixture({ report: { exitCode: 0 } });
  const infraBin = makeNormalCiGh(
    fInfra.root,
    {
      headRefOid: "sha-timeout",
      headRefName: "feat/demo",
      statusCheckRollup: [{ name: "ci", status: "COMPLETED", conclusion: "TIMED_OUT", detailsUrl: "https://github.com/ancure-2004/demo/actions/runs/501" }],
    },
    fInfra.commentLog,
  );
  fInfra.env.PATH = `${infraBin}:${process.env.PATH ?? ""}`;
  const infraAction = runPoll(fInfra, "conv-1");
  assert.equal(infraAction.kind, "infra-error");
  assert.equal(infraAction.retriesUsed, 0);

  const fFail = makeFixture({ report: { exitCode: 1 } });
  const failBin = makeNormalCiGh(
    fFail.root,
    {
      headRefOid: "sha-code-fail",
      headRefName: "feat/demo",
      statusCheckRollup: [{ name: "ci", status: "COMPLETED", conclusion: "FAILURE", detailsUrl: "https://github.com/ancure-2004/demo/actions/runs/502" }],
    },
    fFail.commentLog,
    "AssertionError: expected 1 to equal 2",
  );
  fFail.env.PATH = `${failBin}:${process.env.PATH ?? ""}`;
  const failAction = runPoll(fFail, "conv-2");
  assert.equal(failAction.kind, "resume-worker");
  assert.equal(failAction.reason, "gate-failed");
  assert.match(failAction.prompt ?? "", /AssertionError: expected 1 to equal 2/);

  const fGreen = makeFixture({
    report: { exitCode: 0 },
    reviewText: [
      "MUST-FIX",
      "- none",
      "SUGGESTIONS",
      "- none",
      "MERGE DANGER",
      "door: two-way",
      "blast radius: low",
      "could break: none",
      "safe because: tests pass",
      "CHECK IDEAS",
      "- none",
    ].join("\n"),
  });
  const greenBin = makeNormalCiGh(
    fGreen.root,
    {
      headRefOid: "sha-green-normal",
      headRefName: "feat/demo",
      statusCheckRollup: [{ name: "ci", status: "COMPLETED", conclusion: "SUCCESS", detailsUrl: "https://github.com/ancure-2004/demo/actions/runs/503" }],
    },
    fGreen.commentLog,
  );
  fGreen.env.PATH = `${greenBin}:${process.env.PATH ?? ""}`;
  const greenAction = runPoll(fGreen, "conv-3");
  assert.equal(greenAction.kind, "approved");
  assert.equal(greenAction.commentPosted, true);
  assert.match(readFileSync(fGreen.commentLog, "utf8"), /## Guildhall Evidence Pack/);
});
