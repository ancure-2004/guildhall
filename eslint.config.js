/**
 * The Home's lint: built-in eslint and typescript-eslint rules, plus local rules
 * defined here, each with bad and good examples in checks/ (held by checks/rules-have-examples.test.ts). Fix the code, never
 * this file, to make a finding go away; inline disable comments do nothing.
 */
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";
import { DOORS, doorRules } from "./eslint-doors.js";

/**
 * The seam (spec, Testing Decisions): tests drive `guild` only through guild/test/harness.ts,
 * so a test file may not import guild/src or adapters/ itself (examples: checks/seam-rule.test.ts).
 */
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

/**
 * One writer per durable file (ADR 0006): node:fs write functions only in each file's owner.
 * FILE_OWNERS maps each owner module to the durable file or state it alone writes.
 * A new durable file gets a new owner module, added here by a Check-maker Ticket
 * (examples: checks/one-writer-rule.test.ts).
 */
const FILE_OWNERS = {
  "guild/src/gate/gate.ts": "state/gate-requests.jsonl",
  "guild/src/hook/lint-notes.ts": "state/lint-notes/",
  "guild/src/hook/index.ts": "GUILD_HOOK_LOG",
  "guild/src/config/turn-budget.ts": "turns.log, turn-stop and turn-warned in a Worker's GUILD_STATE",
  "guild/src/runner/state.ts": "state/runner.json, state/outcomes.jsonl, state/events.jsonl, state/verifier-queue.json, runs/<ticket>/attempt-N/worker.log, gate-report.md and must-fix.md, runs/<ticket>/review-<n>/worker.log, diff.patch, pr-summary.md, baseline.json and template.md, runs/<ticket>/review.json, runs/<ticket>/pr-body.md, the throwaway delivery folder holding the branch bundle (removed), a delivered Ticket's copy (removed), and the red-on-base base checkouts (runs/<ticket>/base-attempt-<n>), evidence/<ticket>/attempt-N/verify.log",
  "guild/src/project/neutral-repo.ts": "the Gate's throwaway repo (a temp folder holding the base's .gitignore files, or two files to diff), removed when its step ends",
  "guild/src/gate/reinstall.ts": "the files a Ticket's copy holds that the base's .gitignore files ignore (installed tools, caches), removed before each ./verify run",
  "guild/src/runner/home.ts": "<state>/runs/<ticket>/homes and cache, the Ticket's throwaway HOMEs and package cache for boxed steps, and <state>/caches/<project>/npm, the Project's npm cache",
  "adapters/install-log.ts": "harness config through InstallLog",
  "adapters/agy/agy-state.ts": "the throwaway agy state folder, <attempt>/gemini (a copy of the agy parts of ~/.gemini)",
  "adapters/shared/throwaway-home.ts": "the macOS throwaway home (<attempt>/home) and Worker throwaway copies cleanup",
  "adapters/agy/cloud-records.ts": "a Cloud Worker Attempt's records: <attempt>/screen.txt, cloud-stop.txt and cloud-done.json",
  "guild/src/delivery/issue.ts": "runs/<ticket>/issue.json, the number of the Ticket's Issue",
  "guild/src/tickets/tomorrow.ts": "backlog/tomorrow.md, plain-text notes for tomorrow",
  "guild/src/project/project-ci.ts": "projects/<name>/.github/workflows/ci.yml, the Project's CI workflow",
  "guild/src/project/project-init.ts": "projects/<name>/setup, verify, checks/lint.json, checks/servers.json, GLOSSARY.md, AGENTS.md, and cards/<name>.md",
  "guild/src/commands/init.ts": "Home starter files (AGENTS.md, ABOUT_ME.md, guild.config.json, .gitignore, roles/, playbooks/, skills/, standards/base.md) and ~/.config/guildhall/home",
  "guild/src/commands/sync.ts": "Home starter asset sync (roles/, playbooks/, skills/, standards/) from PACKAGE_ROOT into HOME_ROOT",
  "guild/src/bridge/slack-state.ts": "state/slack-bridge.json, persisted Slack bridge notification and digest state",
  "guild/src/commands/coord.ts": "state/projects/<project>/coord-session.json, notes.md and MEMORY.md checkpoints for guild coord",
  "guild/src/commands/dispatch.ts": "state/tickets/<project>/dispatch-*.md standalone fast-dispatch Ticket files",
};
const FS_WRITES = [
  "writeFile", "writeFileSync", "appendFile", "appendFileSync", "rename", "renameSync", "rm", "rmSync",
  "unlink", "unlinkSync", "copyFile", "copyFileSync", "cp", "cpSync", "symlink", "symlinkSync",
  "truncate", "truncateSync", "createWriteStream",
];
/** Other routes to a write: fd-based writes, the promises object, and the default import, which gives the whole module. */
const FS_BYPASSES = ["open", "openSync", "write", "writeSync", "writev", "writevSync", "promises", "default"];
const oneWriterMessage =
  `Durable files have one writer (ADR 0006): ${Object.entries(FILE_OWNERS)
    .map(([owner, file]) => `${file} in ${owner}`)
    .join(", ")}. Call the owner; a new durable file needs its own owner module.`;
const oneWriterRule = [
  "error",
  {
    paths: ["node:fs", "fs", "node:fs/promises", "fs/promises"].map((name) => ({
      name,
      importNames: [...FS_WRITES, ...FS_BYPASSES],
      message: oneWriterMessage,
    })),
  },
];
/** A dynamic import of node:fs or its promises module, which no-restricted-imports does not see. */
const oneWriterDynamicRule = [
  "error",
  {
    selector: "ImportExpression[source.value=/^(node:)?fs(\\/promises)?$/]",
    message: oneWriterMessage,
  },
];

/**
 * The only comment is a doc comment directly above the code it explains (ADR 0006):
 * no line comments, no trailing comments, no plain block comments. Its position is
 * checked, never its words (examples: checks/doc-comments-rule.test.ts).
 */
const docCommentsOnly = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      only:
        "Only a /** */ doc comment directly above the code it explains (ADR 0006). " +
        "Move the why into that doc comment, or into an ADR or adapters/agy/FACTS.md and point to it; delete narration.",
    },
  },
  create(context) {
    const source = context.sourceCode;
    /** A doc comment with code, not a blank line, another comment or a closing bracket, on the very next line, and nothing before it on its own line. */
    function isDocAbove(comment) {
      if (comment.type !== "Block" || !comment.value.startsWith("*")) return false;
      const before = source.getTokenBefore(comment, { includeComments: true });
      if (before && before.loc.end.line === comment.loc.start.line) return false;
      const after = source.getTokenAfter(comment, { includeComments: true });
      const closes = after?.type === "Punctuator" && ["}", ")", "]"].includes(after.value);
      return Boolean(after) && !closes && after.type !== "Block" && after.type !== "Line" && after.loc.start.line === comment.loc.end.line + 1;
    }
    return {
      Program() {
        for (const comment of source.getAllComments()) {
          if (comment.type === "Shebang" || isDocAbove(comment)) continue;
          context.report({ loc: comment.loc, messageId: "only" });
        }
      },
    };
  },
};

/**
 * A test declares its tests and starts its processes through the harness (ADR 0006, examples: checks/harness-only-rule.test.ts):
 * the harness's test sets the time limit and sweeps stray processes, and startProcess and runSync tag every process.
 * processes.ts is where node:test and node:child_process are wrapped.
 */
const harnessOnlyMessage =
  "Tests go through the harness (ADR 0006): import test, startProcess and runSync from ./harness.ts, not node:test or node:child_process. " +
  "Its test sets the time limit and stops stray processes; startProcess and runSync tag every process they start.";
const harnessOnlyRule = [
  "error",
  {
    paths: [
      { name: "node:test", importNames: ["test"], message: harnessOnlyMessage },
      { name: "node:child_process", message: harnessOnlyMessage },
      { name: "child_process", message: harnessOnlyMessage },
    ],
  },
];

/** node:test runs top-level tests itself; their returned promise is meant to be dropped. */
const floatingPromisesRule = [
  "error",
  { allowForKnownSafeCalls: [{ from: "package", package: "node:test", name: ["test", "describe", "it"] }] },
];

export default defineConfig(
  { ignores: ["node_modules/", "dist/", "projects/", "state/", "backlog/", "evidence/", ".claude/"] },
  { linterOptions: { noInlineConfig: true } },
  {
    files: ["**/*.ts", "**/*.js"],
    plugins: { guild: { rules: { "doc-comments-only": docCommentsOnly, ...doorRules } } },
    rules: {
      "guild/doc-comments-only": "error",
      /** An agent reads a file whole; past 450 lines, split it (checks/file-length-rule.test.ts). */
      "max-lines": ["error", { max: 450, skipBlankLines: true, skipComments: true }],
    },
  },
  {
    files: ["**/*.ts"],
    extends: [js.configs.recommended, tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/no-floating-promises": floatingPromisesRule,
    },
  },
  {
    files: ["guild/src/**/*.ts", "adapters/**/*.ts"],
    ignores: Object.keys(FILE_OWNERS),
    rules: { "no-restricted-imports": oneWriterRule, "no-restricted-syntax": oneWriterDynamicRule },
  },
  ...Object.values(DOORS).map((door) => ({
    files: ["guild/src/**/*.ts", "adapters/**/*.ts"],
    ignores: [...door.doors, ...door.allowed],
    rules: { [door.id]: "error" },
  })),
  {
    files: ["adapters/*/**/*.ts"],
    ignores: ["adapters/shared/**", ...Object.keys(FILE_OWNERS)],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: oneWriterRule[1].paths,
          patterns: [
            {
              regex: "^(\\.\\./)+(?!shared/)(agy|claude-code|opencode)/",
              message: "Adapters may not import from another vendor adapter; share code via adapters/shared/.",
            },
          ],
        },
      ],
    },
  },
  {
    files: Object.keys(FILE_OWNERS).filter((f) => f.startsWith("adapters/") && !f.startsWith("adapters/shared/")),
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^(\\.\\./)+(?!shared/)(agy|claude-code|opencode)/",
              message: "Adapters may not import from another vendor adapter; share code via adapters/shared/.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["guild/test/**/*.ts"],
    ignores: ["guild/test/harness.ts", "guild/test/processes.ts", "guild/test/fixtures/**"],
    rules: { "no-restricted-imports": ["error", { patterns: seamRule[1].patterns, paths: harnessOnlyRule[1].paths }] },
  },
);
