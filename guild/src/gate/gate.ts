/**
 * The Gate entry point (ADR 0002): where a Worker's "I'm done" goes.
 * Day 1 check (ticket 13): every file the Worker's checkout changed since its
 * base commit must be inside its Role's allowed files, judged by the same code
 * as Rail 1 (judgeWrite). This catches every route a file could change by,
 * shell included. Then (ticket 16) every changed file must be clean under the
 * Project's per-edit lint, so lint findings never die unseen when a Worker stops.
 * Otherwise it only records "gate requested"; the real Gate
 * (the Runner's Gate, gate/run.ts, after the Worker exits) also runs the Verifier and
 * Seam tests and decides pass or fail by script.
 * Nothing the Worker says is passed in here, so a Worker's own claim of
 * verification can never become a recorded pass.
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { stateDir } from "../config/state.ts";
import { gitSync } from "../sandbox/git-safe.ts";
import { reviewerChanges } from "../review/review-baseline.ts";
import { RUNNER_FILES } from "../tickets/copy-changes.ts";
import { judgeWrite, NO_PROJECT_DIR, projectRoot } from "../hook/allowed-files.ts";
import { capFindings, hookLintBox, lintCommandFromEnv, lintFile, type LintBox } from "../hook/lint.ts";

export type GateRequest = {
  ticket: string;
  role: string | undefined;
  /** The Worker's folder, its copy of the Project (GUILD_PROJECT_DIR); undefined when unset. */
  projectDir: string | undefined;
  /** The commit the Worker's branch started from (GUILD_BASE); undefined when unset. */
  base: string | undefined;
  conversationId?: string;
  /** The Reviewer's review folder (GUILD_REVIEW_DIR) with the Runner's baseline of what the copy held when it started (review-baseline.ts); only the Reviewer Role's stop uses it. */
  reviewDir?: string;
  /** The lint command and the box it runs in, when the Runner judges (it read the command at the base commit, gate/base-config.ts); absent for the Worker's own Stop hook, which uses GUILD_LINT inside the Worker's box. */
  lint?: { command: string[]; box: Exclude<LintBox, "inside"> } | "none";
};

/**
 * What the Gate decided. "gate requested": nothing wrong found, waiting for the
 * real Gate (Day 3). "refused": the Worker must fix `reason` and stop again.
 * "not checked": the Gate could not run, which the Worker can't fix; never a pass.
 */
export type GateVerdict =
  | { status: "gate requested" }
  | { status: "refused"; reason: string }
  | { status: "not checked"; reason: string };

function git(cwd: string, args: string[]): { ok: boolean; out: string } {
  const r = gitSync(cwd, undefined, args);
  return { ok: r.status === 0, out: r.stdout };
}

const nulList = (s: string) => s.split("\0").filter(Boolean);

/**
 * Files changed in the checkout since `base`, by the checkout's own git: committed, staged, unstaged, deleted, both sides of a
 * rename, and untracked (not gitignored) files. Paths are relative to `root`. Undefined when `base` is not a commit. This trusts
 * the checkout's git, so only code inside the Worker's own box may use it (its Stop hook); the Runner decides with copyChanges
 * (copy-changes.ts), which never runs git in the Ticket's copy.
 */
export function changedFiles(root: string, base: string): string[] | undefined {
  if (!git(root, ["rev-parse", "--verify", "--quiet", `${base}^{commit}`]).ok) return undefined;
  const diff = git(root, ["diff", "--no-ext-diff", "--no-textconv", "--name-only", "--no-renames", "-z", base, "--"]);
  const untracked = git(root, ["ls-files", "--others", "--exclude-standard", "-z"]);
  if (!diff.ok || !untracked.ok) return undefined;
  return [...new Set([...nulList(diff.out), ...nulList(untracked.out)])].filter((f) => !RUNNER_FILES.includes(f)).sort();
}

/** Judge what the checkout holds by its own git, without recording it: the Worker's own Stop hook, inside its box. */
export function judgeCheckout(req: GateRequest): GateVerdict {
  const root = projectRoot(req.projectDir);
  if (!root) return { status: "not checked", reason: `${NO_PROJECT_DIR}, so the Gate can't see what the Worker changed; nothing passes` };
  if (!req.base) return { status: "not checked", reason: "GUILD_BASE is not set, so the Gate can't see what the Worker changed; nothing passes" };
  const files = changedFiles(root, req.base);
  if (!files) return { status: "not checked", reason: `GUILD_BASE (${req.base}) is not a commit in ${root}, so the Gate can't see what the Worker changed; nothing passes` };
  if (req.role === "reviewer") return judgeReviewer(req, root, files);
  return judgeChangedFiles(req, root, files);
}

/**
 * A Reviewer's stop (ticket 18): the copy holds the Builder's diff, so only what changed since the Runner's baseline counts, and any such
 * change is refused (a Reviewer may change nothing). Without a baseline nothing is judged: "not checked", never a pass.
 */
function judgeReviewer(req: GateRequest, root: string, files: string[]): GateVerdict {
  const changed = req.reviewDir ? reviewerChanges(req.reviewDir, root, files) : undefined;
  if (!changed) return { status: "not checked", reason: "GUILD_REVIEW_DIR has no baseline, so the Gate can't see what the Reviewer changed; nothing passes" };
  if (changed.length === 0) return { status: "gate requested" };
  return { status: "refused", reason: `the Gate refused: the Reviewer is read-only but changed: ${changed.join(", ")}; undo those changes and stop again` };
}

/** Judge a list of changed files (relative to `root`): each inside the Role's allowed files, then clean under the Project's lint. The Runner's Gate step after a Worker exits, with the list copyChanges made. */
export function judgeChangedFiles(req: GateRequest, root: string, files: string[]): GateVerdict {
  const outside = files.filter((f) => !judgeWrite(req.role, join(root, f), root).allowed);
  if (outside.length > 0) {
    const who = req.role ? `the ${req.role} Role's allowed files` : "any Role's allowed files (GUILD_ROLE is empty)";
    return {
      status: "refused",
      reason: `the Gate refused: you changed files outside ${who}: ${outside.join(", ")}; undo those changes (git checkout ${req.base} -- <file>, or delete a new file) and stop again`,
    };
  }
  const findings = lintChanged(root, files, req.lint);
  if (findings.length === 0) return { status: "gate requested" };
  return { status: "refused", reason: `the Gate refused: lint findings in files you changed; fix them and stop again: ${capFindings(findings).join("; ")}` };
}

/**
 * Lint before the Worker closes: every file the branch changed, as it is now,
 * with the Project's per-edit lint. Findings saved for a later model call may
 * never have been delivered, or were ignored; this is the last chance.
 */
function lintChanged(root: string, files: string[], lint: GateRequest["lint"]): string[] {
  if (lint === "none") return [];
  const command = lint?.command ?? lintCommandFromEnv();
  if (!command) return [];
  return files.flatMap((file) => lintFile(command, root, file, lint?.box ?? hookLintBox()));
}

export function requestGate(req: GateRequest): GateVerdict {
  const verdict = judgeCheckout(req);
  const dir = stateDir();
  mkdirSync(dir, { recursive: true });
  const record = { at: new Date().toISOString(), ...req, ...verdict };
  appendFileSync(join(dir, "gate-requests.jsonl"), JSON.stringify(record) + "\n");
  return verdict;
}

export type CloudGateExit = 0 | 1 | 2;

export type CloudGateFailure = {
  check: string;
  file?: string;
  line?: number;
  reason: string;
};

export type CloudGateReport = {
  schemaVersion: 1;
  exitCode: CloudGateExit;
  status: "pass" | "fail" | "infra";
  verifyCmd: string;
  durationMs: number;
  commit?: string;
  screenshots: string[];
  failures: CloudGateFailure[];
};

const TSC_ERROR_RE = /^(.+?)\((\d+),\d+\):\s*error\s+(TS\d+:\s*.+)$/;
const ESLINT_FILE_RE = /^(\/|\.{0,2}\/|[\w.-]+\/)[^\s:]+\.[cm]?[jt]sx?$/;
const ESLINT_RULE_RE = /^\s+(\d+):\d+\s+error\s+(.+)$/;

/** Normalize any raw exit code into the Cloud Gate contract: 0 pass, 1 code fail, 2 infra. */
export function normalizeCloudGateExit(raw: number): CloudGateExit {
  if (raw === 0) return 0;
  if (raw === 1) return 1;
  return 2;
}

/** Extract structured TypeScript, ESLint, and verify step failures from a combined verify log. */
export function parseVerifyFailures(output: string): CloudGateFailure[] {
  const failures: CloudGateFailure[] = [];
  let currentEslintFile: string | undefined;
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    const tsc = line.match(TSC_ERROR_RE);
    if (tsc) {
      failures.push({ check: "typecheck", file: tsc[1], line: Number(tsc[2]), reason: tsc[3].trim() });
      continue;
    }
    const eslint = line.match(ESLINT_RULE_RE);
    if (eslint && currentEslintFile) {
      failures.push({ check: "lint", file: currentEslintFile, line: Number(eslint[1]), reason: eslint[2].trim() });
      continue;
    }
    if (ESLINT_FILE_RE.test(line.trim())) {
      currentEslintFile = line.trim();
      continue;
    }
    if (/^verify:\s+.+\s+FAILED\b/.test(line)) {
      const check = line.replace(/^verify:\s+/, "").replace(/\s+FAILED.*$/, "").trim();
      if (!failures.some((f) => f.check === check)) {
        failures.push({ check, reason: line.trim() });
      }
    }
  }
  return failures;
}

/** Build a structured CloudGateReport from a raw verify exit code and combined log output. */
export function buildCloudGateReport(input: {
  exitCode: number;
  output: string;
  durationMs: number;
  verifyCmd?: string;
  commit?: string;
  screenshots?: string[];
}): CloudGateReport {
  const exitCode = normalizeCloudGateExit(input.exitCode);
  const status = exitCode === 0 ? "pass" : exitCode === 1 ? "fail" : "infra";
  let failures: CloudGateFailure[] = [];
  if (exitCode === 1) {
    failures = parseVerifyFailures(input.output);
    if (failures.length === 0) {
      const lastLine = input.output.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop() ?? "verify failed";
      failures.push({ check: "verify", reason: lastLine });
    }
  } else if (exitCode === 2) {
    const lastLine = input.output.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop() ?? `infra error (exit ${input.exitCode})`;
    failures.push({ check: "infra", reason: lastLine });
  }
  return {
    schemaVersion: 1,
    exitCode,
    status,
    verifyCmd: input.verifyCmd ?? "./verify",
    durationMs: input.durationMs,
    ...(input.commit ? { commit: input.commit } : {}),
    screenshots: input.screenshots ?? [],
    failures,
  };
}

/** Write a CloudGateReport JSON file, creating parent directories as needed. */
export function writeCloudGateReport(filePath: string, report: CloudGateReport): void {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(report, null, 2) + "\n", "utf8");
}

/** Read and parse a CloudGateReport JSON file. */
export function readCloudGateReport(filePath: string): CloudGateReport {
  return JSON.parse(readFileSync(filePath, "utf8")) as CloudGateReport;
}

function flagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  const val = args[idx + 1];
  if (val === undefined || val.startsWith("--")) return undefined;
  return val;
}

function runEmitReportCli(args: string[]): number {
  const outPath = flagValue(args, "--emit-report");
  if (!outPath) {
    console.error("gate.ts: --emit-report <path> is required");
    return 1;
  }
  const rawExit = Number(flagValue(args, "--exit-code") ?? "2");
  const logPath = flagValue(args, "--log");
  const durationMs = Number(flagValue(args, "--duration-ms") ?? "0");
  const verifyCmd = flagValue(args, "--verify-cmd");
  const commit = flagValue(args, "--commit");
  const screenshotsRaw = flagValue(args, "--screenshots") ?? "";
  const screenshots = screenshotsRaw.split(",").map((s) => s.trim()).filter(Boolean);
  const output = logPath ? readFileSync(logPath, "utf8") : "";
  const report = buildCloudGateReport({
    exitCode: Number.isFinite(rawExit) ? rawExit : 2,
    output,
    durationMs: Number.isFinite(durationMs) ? durationMs : 0,
    ...(verifyCmd ? { verifyCmd } : {}),
    ...(commit ? { commit } : {}),
    screenshots,
  });
  writeCloudGateReport(outPath, report);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename) && process.argv.includes("--emit-report")) {
  process.exitCode = runEmitReportCli(process.argv.slice(2));
}
