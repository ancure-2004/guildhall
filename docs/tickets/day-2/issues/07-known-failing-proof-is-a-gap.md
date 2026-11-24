# 07: A proof on the known-failures list is a gap

**What to build:** the `feature-map` check stops counting a proof whose test is on `verifier/known-failures.txt`. Such a test fails on every run (most need a real AI model, which the Verifier stubs), so it proves nothing today. A sub-feature whose only proofs are known failures becomes a gap, and the report says why.

**Project:** herald-agent, branch `feat/verifier` in `projects/herald-verifier`. The Master merges.

**Role:** Verifier-keeper (built by the Chief with a Haiku subagent)

**Playbook:** feature

**Blocked by:** 06

**Status:** approved by the Master 2026-11-24 (Option 1 after ticket 06: "count a test that is expected to fail as a gap"); done (herald `feat/verifier` c3f1c40, not merged)

**Model hint:** haiku, checked by the Chief

**Copy-from:** `verifier/feature-coverage.ts` (`gapsOf`) and `verifier/known-failures.ts` (`knownFailures`). Tests: `verifier/tests/feature-map-helpers.ts`.

## Matching ids

The map writes full pytest ids from herald's root (`tests/backend/test_x.py::test_y`, `tests/e2e/.../test_z.py::test_w`). The list writes backend ids as pytest prints them from `backend/` (`test_x.py::test_y`) and e2e ids in full. A map id `tests/backend/<rest>` matches a list line `<rest>`; any other map id matches a list line equal to it. A `[param]` suffix on either side is ignored when comparing.

## Locked checks (exact)

1. A proof whose test id matches a known-failures line covers nothing: a sub-feature covered only by such proofs is a gap.
2. In the report such a gap reads `<sub-id> (<entry id>) - proof known to fail: <test id>` (every such test listed); a gap with no proof at all reads as today.
3. The per-feature line shows both counts: `<entry id>: N proof(s), K known to fail`.
4. Never a break: a known-failing proof never fails the check, and the status is unchanged.
5. A missing `known-failures.txt` means no known failures (no break).

## Acceptance criteria

- [x] Every locked check has a Seam test; existing tests still pass; no file over 300 lines.
- [x] README's Feature map section says a known-failing proof counts as a gap.

## Proof (the Chief runs it)

1. Clean worktree on `feat/verifier`: `./verify` exit 0; the gap count rises from 26 by the sub-features whose only proofs are on the list, each named with its test.

## Out of scope

Removing lines from the known-failures list; the speed-up ticket; choosing tests by changed files (step 6).

## Comments

- **Built** by a Haiku subagent test-first (7 Seam tests; 5 red first, 2 guard tests), checked by the Chief. 89 Verifier tests pass.
- **Proof** on `feat/verifier`: exit 0, gaps 26 → 40. The 14 new gaps are proofs on `feat/verifier`'s long list (48 E2E tests quarantined there); `fix/e2e-seed`'s shorter list will bring most back once it sits on top of this branch, leaving 4 (inbox.reply-suggestions and the three Call Briefs parts, which need a real AI model). `attention.live-logs` stays covered: one of its two proofs passes.
- **Not handled:** an unreadable (not missing) `known-failures.txt` still stops the run with exit 2, as it already did for backend-tests and e2e.
