/**
 * Add-time checks for a Worker Ticket (spec 0003 stories 6-8, ADR 0011):
 * checks touches against Role denies and line limits at the Project's local `origin/main` ref,
 * checks pattern file existence and Seam test file red-on-base at `origin/main`, and warns on size rules.
 */
import { lstatSync } from "node:fs";
import { basename } from "node:path";
import { gitSync, trustedGitDir } from "../sandbox/git-safe.ts";
import { globMatch } from "../hook/glob.ts";
import { isReadOnly, loadRole } from "../config/roles.ts";
import type { TicketHeader } from "./ticket.ts";

export type TicketChecksResult = {
  refusals: string[];
  warnings: string[];
};

/** Max stdout buffer (10 MB) when reading a file blob from `origin/main`. */
const MAX_BLOB_BYTES = 10 * 1024 * 1024;

/** Count lines in text, excluding trailing empty newline. */
function countLines(text: string): number {
  if (text.length === 0) return 0;
  const lines = text.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines.length;
}

/** Whether a path points to a test folder or test file. */
function isTestPath(path: string): boolean {
  return (
    path.startsWith("guild/test/") ||
    path.startsWith("tests/") ||
    path.endsWith(".test.ts") ||
    path.endsWith(".test.js") ||
    basename(path).startsWith("test_")
  );
}

/** Normalize a repo-relative path for git `rev:path` lookups; undefined if empty or unsafe. */
function gitPathOf(path: string): string | undefined {
  const cleaned = path.replace(/^(?:\.\/)+/, "");
  if (cleaned === "" || cleaned.startsWith("/") || cleaned.includes("\0")) return undefined;
  return cleaned;
}

/** Whether a Python test function target (e.g. `test_name` or `Class::test_name[param]`) already exists at `baseRef`. */
function functionExistsAtRef(masterDir: string, trusted: string, file: string, target: string, baseRef: string): boolean {
  const content = readAtRef(masterDir, trusted, file, baseRef);
  if (content === undefined) return false;
  const leaf = target.split("::").pop()?.replace(/\[.*$/, "") ?? "";
  if (leaf === "") return true;
  const escaped = leaf.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^\\s*(?:async\\s+)?def\\s+${escaped}\\s*\\(`, "m").test(content);
}

/** Whether `origin/main` resolves to a commit in `masterDir`. */
function hasOriginMain(masterDir: string, trusted: string): boolean {
  return gitSync(masterDir, trusted, ["rev-parse", "--verify", "--quiet", "origin/main^{commit}"]).status === 0;
}

/** Whether `path` exists at `baseRef` in `masterDir`. */
function existsAtRef(masterDir: string, trusted: string, path: string, baseRef: string): boolean {
  const gitPath = gitPathOf(path);
  if (gitPath === undefined) return false;
  return gitSync(masterDir, trusted, ["cat-file", "-e", `${baseRef}:${gitPath}`]).status === 0;
}

/** Read a file blob's UTF-8 text at `baseRef` in `masterDir`, or undefined when absent or not a blob. */
function readAtRef(masterDir: string, trusted: string, path: string, baseRef: string): string | undefined {
  const gitPath = gitPathOf(path);
  if (gitPath === undefined) return undefined;
  const typeCheck = gitSync(masterDir, trusted, ["cat-file", "-t", `${baseRef}:${gitPath}`]);
  if (typeCheck.status !== 0 || typeCheck.stdout.trim() !== "blob") return undefined;
  const content = gitSync(masterDir, trusted, ["cat-file", "-p", `${baseRef}:${gitPath}`], MAX_BLOB_BYTES);
  return content.status === 0 ? content.stdout : undefined;
}

/** Extract the content of the ## Follow the pattern in section. */
function findPatternSection(text: string): string | undefined {
  const lines = text.split("\n").map((l) => l.replace(/\r$/, ""));
  const end = lines.findIndex((l, i) => i > 0 && l.trimEnd() === "---");
  const body = end !== -1 ? lines.slice(end + 1) : lines;
  let inSection = false;
  const sectionLines: string[] = [];
  for (const line of body) {
    const heading = line.match(/^##\s+(.*)$/);
    if (heading) {
      if (inSection) break;
      if (heading[1].trim().toLowerCase().startsWith("follow the pattern in")) {
        inSection = true;
      }
    } else if (inSection) {
      sectionLines.push(line);
    }
  }
  return inSection ? sectionLines.join("\n").trim() : undefined;
}

/** Check a Worker Ticket before adding it: returns refusals and warnings. */
export function checkWorkerTicket(
  header: TicketHeader,
  text: string,
  masterDir: string,
  options?: { hasUnmergedBlockers?: boolean },
): TicketChecksResult {
  const refusals: string[] = [];
  const warnings: string[] = [];

  const hasMasterDir = lstatSync(masterDir, { throwIfNoEntry: false }) !== undefined;
  const trusted = hasMasterDir ? trustedGitDir(masterDir) : undefined;
  const hasOrigin = trusted !== undefined && gitSync(masterDir, trusted, ["remote", "get-url", "origin"]).status === 0;
  const baseRef = hasOrigin ? "origin/main" : "main";
  const mainReady =
    trusted !== undefined &&
    (hasOrigin
      ? hasOriginMain(masterDir, trusted)
      : gitSync(masterDir, trusted, ["rev-parse", "--verify", "refs/heads/main"]).status === 0);
  if (hasMasterDir && !mainReady) {
    refusals.push(
      trusted === undefined
        ? `${header.project}: not a trusted git repository with an origin/main ref at ${masterDir}`
        : hasOrigin
          ? `${header.project}: no origin/main ref at ${masterDir}`
          : `${header.project}: no main branch at ${masterDir}`,
    );
  }

  const role = header.role;
  const roleFiles = role ? loadRole(role) : undefined;
  const readOnly = role ? isReadOnly(role) : false;

  if (header.touches.length === 0) {
    warnings.push("no touches: listed, so its files were not checked");
  } else {
    for (const touch of header.touches) {
      if (readOnly) {
        refusals.push(`${touch}: the ${role} Role is read-only; it may not edit files`);
      } else if (roleFiles) {
        const rule = roleFiles.deny.find((d) => globMatch(d.glob, touch));
        if (rule) {
          refusals.push(`${touch}: ${rule.reason}`);
        }
      }

      if (trusted !== undefined && mainReady && header.kind !== "refactor") {
        const content = readAtRef(masterDir, trusted, touch, baseRef);
        if (content !== undefined) {
          const lines = countLines(content);
          if (lines >= 420) {
            refusals.push(`${touch}: has ${lines} lines (at or over the 420-line limit; file limit is 450)`);
          }
        }
      }
    }

    if (trusted !== undefined && mainReady) {
      const newOutsideTests = header.touches.filter(
        (t) => !t.startsWith("guild/test/") && !t.startsWith("tests/") && !existsAtRef(masterDir, trusted, t, baseRef),
      );
      if (newOutsideTests.length > 1) {
        warnings.push(`more than one touches: path that does not exist yet outside test folders (${newOutsideTests.length} files)`);
      }
    }

    const nonAuxiliary = header.touches.filter(
      (t) => basename(t) !== "README.md" && !isTestPath(t),
    );
    if (nonAuxiliary.length > 3) {
      warnings.push(`more than 3 touches: paths besides README.md and test files (${nonAuxiliary.length} files)`);
    }
  }

  if (trusted !== undefined && mainReady) {
    const patternSection = findPatternSection(text);
    if (patternSection !== undefined && !/^none\b/i.test(patternSection)) {
      const matches = [...patternSection.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim());
      for (const p of matches) {
        if (p !== "" && !existsAtRef(masterDir, trusted, p, baseRef)) {
          if (options?.hasUnmergedBlockers) {
            warnings.push(`${p}: pattern file does not exist at ${baseRef} (expected from unmerged blocker)`);
          } else {
            refusals.push(`${p}: pattern file does not exist at ${baseRef}`);
          }
        }
      }
    }

    if (header.redOnBase) {
      for (const cmd of header.seamTests) {
        const matches = [...cmd.matchAll(/([^\s'"]+?\.(?:test\.ts)|(?:[^\s'"]*\/)?test_[^\s'"]+?\.py(?:::[^\s'"]+)?)/g)].map((m) => m[1]);
        for (const raw of matches) {
          const sep = raw.indexOf("::");
          const testFile = sep === -1 ? raw : raw.slice(0, sep);
          const testTarget = sep === -1 ? undefined : raw.slice(sep + 2);
          if (!existsAtRef(masterDir, trusted, testFile, baseRef)) continue;
          if (testTarget !== undefined) {
            if (functionExistsAtRef(masterDir, trusted, testFile, testTarget, baseRef)) {
              refusals.push(`${raw}: Seam test function already exists at ${baseRef}`);
            }
          } else {
            refusals.push(`${testFile}: Seam test file already exists at ${baseRef}`);
          }
        }
      }
    }
  }

  const criteriaCount = text.split("\n").filter((l) => /^\s*-\s*\[ \]\s+/.test(l)).length;
  if (criteriaCount > 5) {
    warnings.push(`more than 5 - [ ] acceptance criteria (${criteriaCount})`);
  }

  return { refusals, warnings };
}
