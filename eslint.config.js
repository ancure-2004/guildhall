// The Home's lint: built-in eslint and typescript-eslint rules only, nothing custom.
// Fix the code, never this file, to make a finding go away.
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

// The seam (spec, Testing Decisions): tests drive `guild` only through guild/test/harness.ts,
// so a test file may not import guild/src or adapters/ itself (examples: checks/seam-rule.test.ts).
const seamRule = [
  "error",
  {
    patterns: [
      {
        regex: "(^|/)(src|adapters)(/|$)",
        message: "Tests go through the guild seam: import from ./harness.ts, not guild/src or adapters/.",
      },
    ],
  },
];

export default defineConfig(
  { ignores: ["node_modules/", "projects/", "state/", "backlog/", "evidence/", ".claude/"] },
  {
    files: ["**/*.ts"],
    extends: [js.configs.recommended, tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // node:test runs top-level tests itself; their returned promise is meant to be dropped.
      "@typescript-eslint/no-floating-promises": [
        "error",
        { allowForKnownSafeCalls: [{ from: "package", package: "node:test", name: ["test", "describe", "it"] }] },
      ],
    },
  },
  {
    files: ["guild/test/**/*.ts"],
    ignores: ["guild/test/harness.ts", "guild/test/fixtures/**"],
    rules: { "no-restricted-imports": seamRule },
  },
);
