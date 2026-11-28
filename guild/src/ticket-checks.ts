/**
 * Add-time checks for a Worker Ticket (spec 0003 stories 6-8, ADR 0011):
 * checks touches against Role denies and line limits in the Master's copy,
 * checks pattern file existence, Seam test file red-on-base, and warns on size rules.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { globMatch } from "./hook/glob.ts";
import { isReadOnly, loadRole } from "./roles.ts";
import type { TicketHeader } from "./ticket.ts";

export type TicketChecksResult = {
  refusals: string[];
  warnings: string[];
};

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
): TicketChecksResult {
  const refusals: string[] = [];
  const warnings: string[] = [];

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

      const fullPath = join(masterDir, touch);
      if (existsSync(fullPath)) {
        try {
          if (statSync(fullPath).isFile()) {
            const lines = countLines(readFileSync(fullPath, "utf8"));
            if (lines >= 280) {
              refusals.push(`${touch}: has ${lines} lines (at or over the 280-line limit; file limit is 300)`);
            }
          }
        } catch (e) {
          void e;
        }
      }
    }

    const newOutsideTests = header.touches.filter(
      (t) => !t.startsWith("guild/test/") && !t.startsWith("tests/") && !existsSync(join(masterDir, t)),
    );
    if (newOutsideTests.length > 1) {
      warnings.push(`more than one touches: path that does not exist yet outside test folders (${newOutsideTests.length} files)`);
    }

    const nonAuxiliary = header.touches.filter(
      (t) => basename(t) !== "README.md" && !isTestPath(t),
    );
    if (nonAuxiliary.length > 3) {
      warnings.push(`more than 3 touches: paths besides README.md and test files (${nonAuxiliary.length} files)`);
    }
  }

  const patternSection = findPatternSection(text);
  if (patternSection !== undefined && !/^none\b/i.test(patternSection)) {
    const matches = [...patternSection.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim());
    for (const p of matches) {
      if (p !== "" && !existsSync(join(masterDir, p))) {
        refusals.push(`${p}: pattern file does not exist in the Master's copy`);
      }
    }
  }

  if (header.redOnBase) {
    for (const cmd of header.seamTests) {
      const matches = [...cmd.matchAll(/([^\s'"]+?\.(?:test\.ts)|(?:[^\s'"]*\/)?test_[^\s'"]+?\.py)/g)].map((m) => m[1]);
      for (const testFile of matches) {
        if (existsSync(join(masterDir, testFile))) {
          refusals.push(`${testFile}: Seam test file already exists in the Master's copy`);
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
