# 04: Verifier shows listed tests that still fail

**What to build:** `./verify` names, on each pytest check's line, the listed (known) tests that still failed in this run, so nobody has to dig them out of the Evidence log. In H-01 a Worker reported "none" still failing while 12 listed E2E tests failed, because `./verify` printed nothing about them (the Master chose this fix, 2026-11-24, with a ticket-writing rule in `AGENTS.md`: never ask a Worker to report what a script can produce).

**Project:** herald-agent, branch `feat/verifier`. `fix/e2e-seed` is rebased on it afterwards.

**Role:** Verifier-keeper (built by the Chief)

**Playbook:** feature

**Blocked by:** 03

**Status:** done (herald `feat/verifier` 9a2a13a, not merged; the Master merges)

**Model hint:** none (the Chief builds it)

**Copy-from:** `verifier/known-failures.ts`: the `fixed:` message part is the pattern.

## Seam

`./verify` run as a program on a fixture copy (as tickets 01-03). Catches: a listed failure going unshown. Misses: nothing new.

## Locked checks

1. A listed test that failed, errored or was skipped in this run is shown on its check's line as one part: `still failing (listed): <id>, <id>, ...`. It does not change the check's status.
2. Each one's full reason stays in `<check>.log` in Evidence (pytest's own summary lines; already there).

## Acceptance criteria

- [x] Shown for both pytest checks; a check with no listed failures shows nothing extra.
- [x] README says so.
- [x] A Seam test for each criterion; no file over 300 lines.

## Comments

- Built test-first by the Chief: one new Seam test (red, then green); one ticket-03 test that expected a bare `e2e: pass` line now expects the three listed ids shown. 32 Seam tests pass.
- Real run on `fix/e2e-seed` (rebased on this): exit 0; `backend-tests` shows its 10 listed failures and `e2e` its 12, on screen.
