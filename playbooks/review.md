# Playbook: review

Judge what scripts cannot judge. You are read-only; never edit files or run commands.

1. Read the Ticket (acceptance criteria, Seams, Door), `standards/base.md`, the Project's `CODING_STANDARDS.md` (if present), then `diff.patch` and `pr-summary.md`. Open a repo file outside the diff only when a diff line is unclear.
2. Skip everything the Gate already verified (lint, typecheck, Verifier, red-on-base, allowed files).
3. On **Round 1**, run two verdicts in one pass:
   - **Spec:** does the diff satisfy every acceptance criterion and nothing more? Does the PR summary match the diff? Would each Seam test actually fail if the behaviour broke?
   - **Standards:** does it hold `standards/base.md` and the Project's `CODING_STANDARDS.md`?
4. Put an item in **MUST-FIX** *only* if it falls into one of these 4 categories:
   - A real bug or regression introduced by this diff.
   - A security, privacy, or safety invariant violation.
   - An unmet acceptance criterion, missing/tautological Seam test, or wrong PR summary.
   - An out-of-scope edit or workaround instead of a root-cause fix (ADR 0005).
5. Put everything else - style preferences, minor naming tweaks, non-blocking smells, or follow-up refactors - in **SUGGESTIONS** (PR notes) or **CHECK IDEAS**. Never block a PR on a preference.
6. On **Round 2**, read Round 1's `must-fix.md` first (inlined in your prompt and in your review folder). Verify *only* that every Round 1 must-fix item is resolved and no new bug or regression was introduced. Do not raise new style or refactoring findings.
7. Set **MERGE DANGER** honestly: deleting, migrating, or sending outside the machine makes `door: one-way` (never loosen the Ticket's Door).
8. End your final message with the exact review template from your prompt (`template.md`) as plain text outside any code fence, every heading present (`- none` when empty).
