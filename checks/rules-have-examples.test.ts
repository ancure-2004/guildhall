/**
 * The examples Check (ADR 0006, eslint.config.js header): every Home lint rule has
 * bad and good examples in checks/. The rules come from the real resolved config
 * of the files they target, not from the config text, so a Home rule added to
 * eslint.config.js without a checks/ example fails here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { ESLint } from "eslint";

const HOME = join(import.meta.dirname, "..");
const eslint = new ESLint({ cwd: HOME });
/** One file per Home rule's target: the guild seam's source, the one-writer adapter, and a seam-bound test. */
const TARGETS = ["guild/src/cli.ts", "adapters/agy/install.ts", "guild/test/cli/cli.test.ts"];
/** Built-in rules the Home configures; any other built-in is a preset, not a Home rule. */
const BUILT_INS = ["no-restricted-imports", "no-restricted-syntax", "max-lines"];

/** Whether a rule entry is on: a severity other than "off" or 0, alone or as the first item of an array. */
function enabled(entry: unknown): boolean {
  const severity: unknown = Array.isArray(entry) ? entry[0] : entry;
  return severity !== "off" && severity !== 0;
}

/** The Home rule ids enabled for the file at `path` (relative to the Home), from the real resolved config. */
async function homeRules(path: string): Promise<string[]> {
  const config = (await eslint.calculateConfigForFile(join(HOME, path))) as { rules?: Record<string, unknown> };
  return Object.entries(config.rules ?? {})
    .filter(([id, entry]) => enabled(entry) && (id.startsWith("guild/") || BUILT_INS.includes(id)))
    .map(([id]) => id);
}

test("every Home lint rule has examples in checks/", async () => {
  const rules = new Set<string>();
  for (const path of TARGETS) for (const id of await homeRules(path)) rules.add(id);
  assert.ok(rules.size >= 3, `expected at least 3 Home lint rules, found: ${[...rules].join(", ") || "none"}`);

  const self = basename(import.meta.filename);
  const examples = readdirSync(join(HOME, "checks"))
    .filter((file) => file.endsWith(".test.ts") && file !== self)
    .map((file) => readFileSync(join(HOME, "checks", file), "utf8"))
    .join("\n");
  for (const rule of rules) {
    assert.ok(
      examples.includes(`"${rule}"`),
      `${rule} is a Home lint rule with no examples in checks/: add bad and good examples (eslint.config.js header, ADR 0006).`,
    );
  }
});
