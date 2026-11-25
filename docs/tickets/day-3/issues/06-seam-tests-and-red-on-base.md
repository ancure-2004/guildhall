# 06: Seam tests and red-on-base

**What to build:** Gate steps 2 and 3, before the Verifier. Step 2 runs the Ticket's `seam-tests` commands on the branch; any failure ends the Attempt with their output. Step 3, only when `red-on-base: yes`: a temporary checkout of the base commit with the branch's test files copied in runs the same commands; they must fail. A command that passes there fails the Attempt: "this test passes on the old code, so it doesn't catch the problem; fix the test". Both run through the Verifier queue. If a Ticket is Blocked and all three Attempts failed at step 3 or at the Verifier with Seam tests passing, the diagnosis adds "likely a planning mistake: check the Seam", and a Verifier failure after passing Seam tests says "the bug is between the Seam and the screen".

**Blocked by:** 04

**Status:** proposed, waiting for the Master's approval

**Model hint:** haiku, checked by the Chief

**Copy-from:** ticket 04's Attempt flow.

**Seam:** `guild run` with a fixture Project whose Seam test passes or fails on the base on demand. Catches: order, red-on-base both ways, skipping step 3 when `red-on-base: no`, the planning flag. Misses: tests that fail on the base for the wrong reason.

- [ ] A failing Seam test on the branch ends the Attempt and the Verifier never runs
- [ ] A Seam test that passes on the base ends the Attempt with the "fix the test" reason
- [ ] With `red-on-base: no` step 3 is skipped
- [ ] Three Attempts failing at step 3 Block with the planning-mistake flag
- [ ] The base checkout is removed afterwards; the Worker's worktree is untouched
- [ ] `npm test` passes
