/**
 * The Gate entry point (ADR 0002): where a Worker's "I'm done" goes.
 * Day 1 check (ticket 13): every file the Worker's checkout changed since its
 * base commit must be inside its Role's allowed files, judged by the same code
 * as Rail 1 (judgeWrite). This catches every route a file could change by,
 * shell included. Then (ticket 16) every changed file must be clean under the
 * Project's per-edit lint, so lint findings never die unseen when a Worker stops.
 * Otherwise it only records "gate requested"; the real Gate
 * (the Runner's Gate, runner-gate.ts, after the Worker exits) also runs the Verifier and
 * Seam tests and decides pass or fail by script.
 * Nothing the Worker says is passed in here, so a Worker's own claim of
 * verification can never become a recorded pass.
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { stateDir } from "./state.ts";
import { checkoutProblem, gitSync } from "./git-safe.ts";
import { judgeWrite, NO_PROJECT_DIR, projectRoot } from "./hook/allowed-files.ts";
import { capFindings, hookLintBox, lintCommandFromEnv, lintFile, type LintBox } from "./hook/lint.ts";

export type GateRequest = {
  ticket: string;
  role: string | undefined;
  /** The Worker's folder, its worktree (GUILD_PROJECT_DIR); undefined when unset. */
  projectDir: string | undefined;
  /** The commit the Worker's branch started from (GUILD_BASE); undefined when unset. */
  base: string | undefined;
  conversationId?: string;
  /** The Project's real git folder (git-safe.ts trustedGitDir): when set, the checkout's .git must lead back to it before git runs there (the Runner sets it; the Worker's own Stop hook, inside the box, does not). */
  trustedGitDir?: string;
  /** The lint command and the box it runs in, when the Runner judges (it read the command at the base commit, runner-lint.ts); absent for the Worker's own Stop hook, which uses GUILD_LINT inside the Worker's box. */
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

function git(cwd: string, args: string[], trusted: string | undefined): { ok: boolean; out: string } {
  const r = gitSync(cwd, trusted, args);
  return { ok: r.status === 0, out: r.stdout };
}

const nulList = (s: string) => s.split("\0").filter(Boolean);

/**
 * Files changed in the checkout since `base`: committed, staged, unstaged,
 * deleted, both sides of a rename, and untracked (not gitignored) files.
 * Paths are relative to `root`. Undefined when `base` is not a commit.
 */
export function changedFiles(root: string, base: string, trusted?: string): string[] | undefined {
  if (!git(root, ["rev-parse", "--verify", "--quiet", `${base}^{commit}`], trusted).ok) return undefined;
  const diff = git(root, ["diff", "--no-ext-diff", "--no-textconv", "--name-only", "--no-renames", "-z", base, "--"], trusted);
  const untracked = git(root, ["ls-files", "--others", "--exclude-standard", "-z"], trusted);
  if (!diff.ok || !untracked.ok) return undefined;
  return [...new Set([...nulList(diff.out), ...nulList(untracked.out)])].sort();
}

/** Judge what the checkout holds, without recording it: the Runner's Gate step after a Worker exits. */
export function judgeCheckout(req: GateRequest): GateVerdict {
  const root = projectRoot(req.projectDir);
  if (!root) return { status: "not checked", reason: `${NO_PROJECT_DIR}, so the Gate can't see what the Worker changed; nothing passes` };
  if (!req.base) return { status: "not checked", reason: "GUILD_BASE is not set, so the Gate can't see what the Worker changed; nothing passes" };
  const problem = req.trustedGitDir === undefined ? undefined : checkoutProblem(root, req.trustedGitDir);
  if (problem !== undefined) return { status: "not checked", reason: `${problem}; nothing passes` };
  const files = changedFiles(root, req.base, req.trustedGitDir);
  if (!files) return { status: "not checked", reason: `GUILD_BASE (${req.base}) is not a commit in ${root}, so the Gate can't see what the Worker changed; nothing passes` };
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
