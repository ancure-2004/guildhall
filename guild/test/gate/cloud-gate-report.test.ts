/**
 * Cloud Gate report emitter tests (Step 3.1, Spec 0011).
 * Runs guild/src/gate/gate.ts as a process with --emit-report against real
 * verify log shapes and asserts the structured gate-report.json contract
 * plus .github/workflows/guild-gate.yml wiring.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { runSync, tempDir, test } from "../harness.ts";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");
const GATE_CLI = join(REPO_ROOT, "guild/src/gate/gate.ts");
const WORKFLOW_FILE = join(REPO_ROOT, ".github/workflows/guild-gate.yml");

type CloudGateReport = {
  schemaVersion: number;
  exitCode: 0 | 1 | 2;
  status: "pass" | "fail" | "infra";
  verifyCmd: string;
  durationMs: number;
  commit?: string;
  screenshots: string[];
  failures: Array<{
    check: string;
    file?: string;
    line?: number;
    reason: string;
  }>;
};

function runEmit(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const r = runSync(process.execPath, [GATE_CLI, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

test("gate-report emits pass (exit 0) with empty failures and preserves metadata", () => {
  const dir = tempDir("cloud-gate-pass-");
  const logFile = join(dir, "verify.log");
  const outFile = join(dir, "gate-report.json");
  writeFileSync(logFile, "verify: typecheck passed\nverify: lint passed\nverify: tests passed\n");

  const r = runEmit([
    "--emit-report",
    outFile,
    "--exit-code",
    "0",
    "--log",
    logFile,
    "--duration-ms",
    "1234",
    "--commit",
    "abc123def456",
    "--screenshots",
    "evidence/a.png,evidence/b.png",
  ]);
  assert.equal(r.status, 0, r.stderr);
  const report = JSON.parse(readFileSync(outFile, "utf8")) as CloudGateReport;
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.exitCode, 0);
  assert.equal(report.status, "pass");
  assert.equal(report.durationMs, 1234);
  assert.equal(report.commit, "abc123def456");
  assert.deepEqual(report.screenshots, ["evidence/a.png", "evidence/b.png"]);
  assert.deepEqual(report.failures, []);
});

test("gate-report parses TypeScript and ESLint failures on exit 1", () => {
  const dir = tempDir("cloud-gate-fail-");
  const logFile = join(dir, "verify.log");
  const outFile = join(dir, "gate-report.json");
  const sample = [
    "guild/src/foo.ts(12,5): error TS2322: Type 'string' is not assignable to type 'number'.",
    "verify: typecheck FAILED",
    "/tmp/repo/guild/src/bar.ts",
    "  8:3  error  Unexpected any  @typescript-eslint/no-explicit-any",
    "verify: lint FAILED",
  ].join("\n");
  writeFileSync(logFile, sample);

  const r = runEmit([
    "--emit-report",
    outFile,
    "--exit-code",
    "1",
    "--log",
    logFile,
    "--duration-ms",
    "4500",
  ]);
  assert.equal(r.status, 0, r.stderr);
  const report = JSON.parse(readFileSync(outFile, "utf8")) as CloudGateReport;
  assert.equal(report.exitCode, 1);
  assert.equal(report.status, "fail");
  assert.ok(report.failures.some((f) => f.check === "typecheck" && f.file === "guild/src/foo.ts" && f.line === 12 && f.reason.includes("TS2322")));
  assert.ok(report.failures.some((f) => f.check === "lint" && f.file === "/tmp/repo/guild/src/bar.ts" && f.line === 8 && f.reason.includes("Unexpected any")));
});

test("gate-report maps exit 2 and unexpected exit codes to infra", () => {
  const dir = tempDir("cloud-gate-infra-");
  const logFile = join(dir, "verify.log");
  const out2 = join(dir, "gate-report-2.json");
  const out137 = join(dir, "gate-report-137.json");
  writeFileSync(logFile, "verify: node_modules is missing; run ./setup first\n");

  const r2 = runEmit(["--emit-report", out2, "--exit-code", "2", "--log", logFile, "--duration-ms", "15"]);
  assert.equal(r2.status, 0, r2.stderr);
  const rep2 = JSON.parse(readFileSync(out2, "utf8")) as CloudGateReport;
  assert.equal(rep2.exitCode, 2);
  assert.equal(rep2.status, "infra");
  assert.ok(rep2.failures.length >= 1);
  assert.ok(rep2.failures[0].reason.includes("node_modules is missing"));

  const r137 = runEmit(["--emit-report", out137, "--exit-code", "137", "--log", logFile, "--duration-ms", "99"]);
  assert.equal(r137.status, 0, r137.stderr);
  const rep137 = JSON.parse(readFileSync(out137, "utf8")) as CloudGateReport;
  assert.equal(rep137.exitCode, 2);
  assert.equal(rep137.status, "infra");
});

test("gate-report rejects missing --emit-report value cleanly", () => {
  const r = runEmit(["--emit-report"]);
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("emit-report"), r.stderr);
});

test("guild-gate.yml workflow runs ./setup, ./verify, emits gate-report.json, and uploads artifact", () => {
  assert.ok(existsSync(WORKFLOW_FILE), ".github/workflows/guild-gate.yml must exist");
  const yml = readFileSync(WORKFLOW_FILE, "utf8");
  assert.ok(yml.includes("fetch-depth: 0"), "workflow must checkout full history for VERIFY_BASE");
  assert.ok(yml.includes("./setup"), "workflow must run ./setup");
  assert.ok(yml.includes("./verify"), "workflow must run ./verify");
  assert.ok(yml.includes("guild/src/gate/gate.ts --emit-report"), "workflow must invoke gate.ts --emit-report");
  assert.ok(yml.includes("actions/upload-artifact@v4"), "workflow must upload artifact");
  assert.ok(yml.includes("if: always()"), "workflow must upload gate-report.json even on failure");
  assert.ok(yml.includes("gate-report.json"), "workflow must upload gate-report.json");
});
