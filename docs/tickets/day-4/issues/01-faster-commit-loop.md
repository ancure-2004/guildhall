# 01: Faster commit loop

**What to build:** commits check what matters for what they change (ADR 0009). A commit whose staged files are all docs (under `docs/` or a Markdown file at the top of the repo, but not `AGENTS.md` or `CLAUDE.md`, which a Check reads) runs only the privacy check. Any other commit runs the privacy check, typecheck, lint and the quick tests: every test file except `runner-*` and `rail-*`. A new pre-push hook runs the full suite and refuses the push if it fails. `npm test` stays the full suite, and there is one npm script for the quick set and one for the full set, so builders and the Chief run the same commands the hooks do.

**Blocked by:** None (can start immediately)

**Status:** done

**Model hint:** haiku, checked by the Chief

**Copy-from:** `.githooks/pre-commit` (the hook to extend, including the `GIT_INDEX_FILE` and privacy-check ordering), `guild/test/privacy-check.test.ts` (driving a hook-style check against a fixture repo).

**Seam:** a throwaway git repo with the Home's hooks installed. The test command is swapped for a stub that records which test set it was asked for. Catches: a docs-only commit that runs tests, a code commit that runs the full suite or skips the quick set, `roles/`/`playbooks/` Markdown wrongly counted as docs, a push that is not refused when the full suite fails, and the privacy check skipped on any commit. Misses: whether the quick set really takes about 45 s on the Master's machine (the Chief times it once by hand).

- [x] A commit staging only `docs/**` and top-level `*.md` files (not `AGENTS.md` or `CLAUDE.md`) runs the privacy check and no tests
- [x] A commit staging any other file (including `roles/*.md` or `playbooks/*.md`) runs typecheck, lint and the quick set, and no `runner-*` or `rail-*` test
- [x] The privacy check still runs first on every commit and still blocks one with a private word
- [x] `git push` runs the full suite and is refused when it fails
- [x] The quick and full sets are npm scripts; `npm test` is still the full suite
- [x] The new test file is not named `runner-*` or `rail-*`, so it runs in the quick set
- [x] `npm test` passes

## Comments

Done 2026-11-26 (Haiku builder). Pre-commit runs the privacy check first, then exits early for docs-only commits (`docs/**` and top-level `*.md`, checked on the staged index before git's env is cleared), and otherwise runs `npm run test:quick`. New `.githooks/pre-push` runs `npm run test:full` and refuses the push on failure. `npm test` is `npm run test:full`; the quick set's file list is `npm run test:quick:files`, a `find` over `guild/test` and `checks` that skips names starting `runner-` or `rail-` (`node --test` globs have no negation). Review fixes 2026-11-26: the staged list uses `--no-renames`, so a move from code into docs/ runs the quick set; `AGENTS.md` and `CLAUDE.md` are not docs; the quick list finds nested tests, tested against a fixture tree. The measured quick set took 1m20s real, not the ~45 s the ADR estimated. `core.hooksPath` is shared by all worktrees and points at the main checkout's `.githooks`, so worktree commits run that copy. The privacy-check ordering test looked for `npm test`; its needle now reads `npm run test:`, same assertion. `node_modules/` in `.gitignore` does not ignore the symlink a worktree needs, so it shows as untracked.
