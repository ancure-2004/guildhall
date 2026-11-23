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

// One writer per durable file (ADR 0006): node:fs write functions only in each file's owner.
// A new durable file gets a new owner module, added here by a Check-maker Ticket
// (examples: checks/one-writer-rule.test.ts).
const FILE_OWNERS = ["guild/src/gate.ts", "guild/src/hook/lint-notes.ts", "guild/src/hook/index.ts", "adapters/install-log.ts"];
const FS_WRITES = [
  "writeFile", "writeFileSync", "appendFile", "appendFileSync", "rename", "renameSync", "rm", "rmSync",
  "unlink", "unlinkSync", "copyFile", "copyFileSync", "cp", "cpSync", "symlink", "symlinkSync",
  "truncate", "truncateSync", "createWriteStream",
];
const oneWriterMessage =
  "Durable files have one writer (ADR 0006): state/gate-requests.jsonl in guild/src/gate.ts, " +
  "state/lint-notes/ in guild/src/hook/lint-notes.ts, GUILD_HOOK_LOG in guild/src/hook/index.ts, " +
  "harness config through InstallLog in adapters/install-log.ts. Call the owner; a new durable file needs its own owner module.";
const oneWriterRule = [
  "error",
  {
    paths: ["node:fs", "fs", "node:fs/promises", "fs/promises"].map((name) => ({
      name,
      importNames: FS_WRITES,
      message: oneWriterMessage,
    })),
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
    files: ["guild/src/**/*.ts", "adapters/**/*.ts"],
    ignores: FILE_OWNERS,
    rules: { "no-restricted-imports": oneWriterRule },
  },
  {
    files: ["guild/test/**/*.ts"],
    ignores: ["guild/test/harness.ts", "guild/test/fixtures/**"],
    rules: { "no-restricted-imports": seamRule },
  },
);
