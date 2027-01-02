/**
 * Cloud Gate-first local Independent Reviewer & Evidence Pack tests (Step 3.2, Spec 0011).
 * Drives guild/src/runner/review.ts with --cloud-review against a fixture Project, a clone
 * copy, a structured gate-report.json, and the stub Adapter (STUB_REVIEW / STUB_ENV_DIR).
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createFixtureProject, runSync, stubAdapterCommand, tempDir, test } from "../harness.ts";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");
const REVIEW_CLI = join(REPO_ROOT, "guild/src/runner/review.ts");

type Fixture = {
  state: string;
  projectDir: string;
  copyDir: string;
  base: string;
  ticketFile: string;
  envDir: string;
  reportFile: string;
  env: NodeJS.ProcessEnv;
};

type CloudReviewOutcome = {
  kind: "approved" | "must-fix" | "gate-failed" | "gate-infra" | "blocked";
  evidencePack?: string;
  comment?: string;
  findings?: string[];
  failures?: Array<{ check: string; file?: string; line?: number; reason: string }>;
  reason?: string;
  end?: string;
};

function makeFixture(report: Record<string, unknown>, opts: { reviewText?: string; reviewMode?: string } = {}): Fixture {
  const root = tempDir("cloud-review-");
  const state = join(root, "state");
  const envDir = join(root, "envs");
  const copyDir = join(root, "copy");
  const reportFile = join(root, "gate-report.json");
  const ticketFile = join(root, "T-1.md");
  mkdirSync(state, { recursive: true });
  mkdirSync(envDir, { recursive: true });

  const fixture = createFixtureProject({ files: { "src/a.ts": "export const a = 1;\n" } });
  const base = fixture.git("rev-parse", "HEAD");
  fixture.git("clone", "--quiet", fixture.dir, copyDir);
  writeFileSync(join(copyDir, "src/new.ts"), "export const n = 2;\n");
  writeFileSync(ticketFile, "---\nproject: herald\nkind: build\ndoor: two-way\n---\n# T-1: Sample\n");
  writeFileSync(reportFile, JSON.stringify(report, null, 2));

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GUILD_STATE: state,
    GUILD_HOME: root,
    STUB_ENV_DIR: envDir,
  };
  if (opts.reviewText !== undefined) {
    const reviewFile = join(root, "review.txt");
    writeFileSync(reviewFile, opts.reviewText);
    env.STUB_REVIEW_FILE = reviewFile;
  }
  if (opts.reviewMode !== undefined) {
    env.STUB_REVIEW = opts.reviewMode;
  }
  return { state, projectDir: fixture.dir, copyDir, base, ticketFile, envDir, reportFile, env };
}

function runCloudReview(f: Fixture): CloudReviewOutcome {
  const r = runSync(
    process.execPath,
    [
      REVIEW_CLI,
      "--cloud-review",
      "--gate-report",
      f.reportFile,
      "--ticket",
      "T-1",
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
    ],
    { cwd: REPO_ROOT, env: f.env, encoding: "utf8" },
  );
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return JSON.parse(r.stdout.trim()) as CloudReviewOutcome;
}

test("cloud gate exit 1 skips the local Reviewer and returns gate-failed", () => {
  const f = makeFixture({
    schemaVersion: 1,
    exitCode: 1,
    status: "fail",
    verifyCmd: "./verify",
    durationMs: 420,
    screenshots: [],
    failures: [{ check: "typecheck", file: "src/a.ts", line: 1, reason: "TS2322: bad type" }],
  });

  const out = runCloudReview(f);
  assert.equal(out.kind, "gate-failed");
  assert.equal(out.failures?.[0]?.check, "typecheck");
  assert.equal(existsSync(join(f.envDir, "T-1.review-1.json")), false);
});

test("cloud gate exit 2 skips the local Reviewer and returns gate-infra", () => {
  const f = makeFixture({
    schemaVersion: 1,
    exitCode: 2,
    status: "infra",
    verifyCmd: "./verify",
    durationMs: 120,
    screenshots: [],
    failures: [{ check: "infra", reason: "npm registry timeout" }],
  });

  const out = runCloudReview(f);
  assert.equal(out.kind, "gate-infra");
  assert.equal(out.failures?.[0]?.check, "infra");
  assert.equal(existsSync(join(f.envDir, "T-1.review-1.json")), false);
});

test("cloud gate exit 0 + Reviewer APPROVE builds sanitized unified Evidence Pack", () => {
  const f = makeFixture(
    {
      schemaVersion: 1,
      exitCode: 0,
      status: "pass",
      verifyCmd: "./verify",
      durationMs: 1500,
      commit: "abc1234",
      screenshots: ["evidence/home.png"],
      failures: [],
    },
    {
      reviewText: [
        "MUST-FIX",
        "- none",
        "SUGGESTIONS",
        "- [standards] /tmp/secret/file.ts:10 | Closes #123 tidy helper name",
        "MERGE DANGER",
        "door: two-way",
        "blast radius: low",
        "could break: formatting only",
        "safe because: tests cover output",
        "CHECK IDEAS",
        "- none",
      ].join("\n"),
    },
  );

  const out = runCloudReview(f);
  assert.equal(out.kind, "approved");
  const reviewEnv = JSON.parse(readFileSync(join(f.envDir, "T-1.review-1.json"), "utf8")) as Record<string, string>;
  assert.equal(reviewEnv.GUILD_ROLE, "reviewer");
  const pack = out.evidencePack ?? "";
  assert.match(pack, /## Guildhall Evidence Pack/);
  assert.match(pack, /PASSED \(exit 0/);
  assert.match(pack, /evidence\/home\.png/);
  assert.match(pack, /APPROVED/);
  assert.match(pack, /## Merge Danger/);
  assert.match(pack, /\*\*Door:\*\* two-way/);
  assert.match(pack, /\*\*Blast radius:\*\* low/);
  assert.match(pack, /\*\*Could break:\*\* formatting only/);
  assert.match(pack, /\*\*Safe because:\*\* tests cover output/);
  assert.match(pack, /## Reviewer suggestions/);
  assert.doesNotMatch(pack, /\/tmp\/secret\/file\.ts/);
  assert.doesNotMatch(pack, /Closes #123/);
});

test("cloud gate exit 0 + Reviewer must-fix returns sanitized bullet comment", () => {
  const f = makeFixture(
    {
      schemaVersion: 1,
      exitCode: 0,
      status: "pass",
      verifyCmd: "./verify",
      durationMs: 900,
      screenshots: [],
      failures: [],
    },
    {
      reviewText: [
        "MUST-FIX",
        "- [spec] /home/user/repo/src/new.ts:1 | Closes #456 missing guard | add exit code check",
        "SUGGESTIONS",
        "- none",
        "MERGE DANGER",
        "door: two-way",
        "blast radius: low",
        "could break: error path",
        "safe because: scoped to one function",
        "CHECK IDEAS",
        "- none",
      ].join("\n"),
    },
  );

  const out = runCloudReview(f);
  assert.equal(out.kind, "must-fix");
  assert.equal(out.findings?.length, 1);
  assert.match(out.findings?.[0] ?? "", /^F1:/);
  const comment = out.comment ?? "";
  assert.match(comment, /## Reviewer Must-Fix/);
  assert.match(comment, /F1:.*add exit code check/);
  assert.doesNotMatch(comment, /\/home\/user\/repo\/src\/new\.ts/);
  assert.doesNotMatch(comment, /Closes #456/);
  const reviewJson = JSON.parse(readFileSync(join(f.state, "runs", "T-1", "review.json"), "utf8")) as { reviewedSince?: string };
  assert.ok(reviewJson.reviewedSince && reviewJson.reviewedSince.length >= 7, "records reviewedSince SHA");
});

test("cloud gate exit 0 + unreadable Reviewer output returns blocked", () => {
  const f = makeFixture(
    {
      schemaVersion: 1,
      exitCode: 0,
      status: "pass",
      verifyCmd: "./verify",
      durationMs: 500,
      screenshots: [],
      failures: [],
    },
    {
      reviewMode: "garbage",
    },
  );

  const out = runCloudReview(f);
  assert.equal(out.kind, "blocked");
  assert.match(out.reason ?? "", /the Reviewer could not run/);
});
