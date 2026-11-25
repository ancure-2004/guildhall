# 06: Seam tests and red-on-base

**What to build:** Gate steps 2 and 3, before the Verifier. Step 2 runs the Ticket's `seam-tests` commands on the branch; any failure ends the Attempt with their output. Step 3, only when `red-on-base: yes`: a temporary checkout of the base commit with the branch's test files copied in runs the same commands; they must fail. A command that passes there fails the Attempt: "this test passes on the old code, so it doesn't catch the problem; fix the test". Both run through the Verifier queue. If a Ticket is Blocked and all three Attempts failed at step 3 or at the Verifier with Seam tests passing, the diagnosis adds "likely a planning mistake: check the Seam", and a Verifier failure after passing Seam tests says "the bug is between the Seam and the screen".

**Blocked by:** 04

**Status:** done

**Model hint:** haiku, checked by the Chief

**Copy-from:** ticket 04's Attempt flow.

**Seam:** `guild run` with a fixture Project whose Seam test passes or fails on the base on demand. Catches: order, red-on-base both ways, skipping step 3 when `red-on-base: no`, the planning flag. Misses: tests that fail on the base for the wrong reason.

- [x] A failing Seam test on the branch ends the Attempt and the Verifier never runs
- [x] A Seam test that passes on the base ends the Attempt with the "fix the test" reason
- [x] With `red-on-base: no` step 3 is skipped
- [x] Three Attempts failing at step 3 Block with the planning-mistake flag
- [x] The base checkout is removed afterwards; the Worker's worktree is untouched
- [x] `npm test` passes

## Comments

**Done 2026-11-26** (Haiku subagent in its own worktree, built in parallel with ticket 05, merged by the Chief; Matt's two-axis review over both). `guild/src/gate-seams.ts`; the base checkout lives in the Attempt's records (`state/runs/<ticket>/attempt-<n>/base-checkout`), gets the Project's setup command, and is removed in a `finally`. Not yet through the Verifier queue (ticket 07).

Review fixes: `conftest.py` counts as a test file, so red-on-base copies pytest's shared fixtures; the Seam note and the planning flag share one condition. Known miss, as the ticket says: a test that fails on the base for the wrong reason (an import error) still counts as red. Found in review: the Gate runs Worker-written code outside `bwrap`; moved into ticket 11.
