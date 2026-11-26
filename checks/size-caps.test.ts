/**
 * Size caps (ADR 0006, ADR 0004, spec story 29): AGENTS.md at most 150 lines, each
 * Role (roles/*.md) at most 30, each Playbook (playbooks/*.md) at most 22 (about 20), and
 * the base standards (standards/base.md) at most 30 (day-4 ticket 08).
 * Lines are newline-terminated, as `wc -l` counts them. The README.md index files are
 * not Roles or Playbooks and are skipped. Files are found by readdirSync, so a new
 * Role or Playbook is covered without editing this test.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readdirSync, readFileSync } from "node:fs";

const HOME = join(import.meta.dirname, "..");

/** The number of newline-terminated lines in the file at `path`, as `wc -l` counts them. */
function lineCount(path: string): number {
  return readFileSync(path, "utf8").split("\n").length - 1;
}

/** The Markdown files in `dir` (relative to the Home), skipping the README.md index. */
function capped(dir: string): string[] {
  return readdirSync(join(HOME, dir))
    .filter((name) => name.endsWith(".md") && name !== "README.md")
    .map((name) => `${dir}/${name}`);
}

/** The finding for `path` if it has more than `cap` lines, otherwise null. */
function overCap(path: string, cap: number, message: (lines: number) => string): string | null {
  const lines = lineCount(join(HOME, path));
  return lines > cap ? message(lines) : null;
}

test("AGENTS.md has at most 150 lines", () => {
  const finding = overCap("AGENTS.md", 150, (lines) =>
    `AGENTS.md has ${lines} lines; it is capped at 150 (pointers only; move detail to a linked doc, AGENTS.md, Maintaining this file).`,
  );
  assert.equal(finding, null);
});

test("every Role (roles/*.md) has at most 30 lines", () => {
  const findings = capped("roles").flatMap((path) => {
    const finding = overCap(path, 30, (lines) =>
      `${path} has ${lines} lines; a Role is capped at 30 (spec story 29). Cut prose or move it to a Playbook, a skill or an ADR.`,
    );
    return finding ? [finding] : [];
  });
  assert.deepEqual(findings, []);
});

test("every Playbook (playbooks/*.md) has at most 22 lines", () => {
  const findings = capped("playbooks").flatMap((path) => {
    const finding = overCap(path, 22, (lines) =>
      `${path} has ${lines} lines; a Playbook is capped at 22 (about 20, ADR 0004). Cut prose or move it to a skill or an ADR.`,
    );
    return finding ? [finding] : [];
  });
  assert.deepEqual(findings, []);
});

test("the base standards (standards/base.md) have at most 30 lines", () => {
  const finding = overCap("standards/base.md", 30, (lines) =>
    `standards/base.md has ${lines} lines; the base standards are capped at 30 (day-4 ticket 08), because every Reviewer reads them. Move a mechanical rule into a Check instead (spec story 68).`,
  );
  assert.equal(finding, null);
});
