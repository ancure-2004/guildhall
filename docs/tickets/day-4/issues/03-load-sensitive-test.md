# 03: A load-sensitive test

**What to build:** the test "guild today shows which Ticket holds the Verifier and which Tickets wait for it, during the run" (in the `runner-parallel` tests) passes whether or not the machine is busy. On Day 4 it went past the 60 s per-test limit 6 times, each time while two full suites were running side by side. Alone it passes in about 4 s. A test that fails only under load can block a commit or a push for no real reason. Find what it waits on that grows with load, and make it wait on the Runner's own state instead of on time. What the test proves must not get weaker.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

**Model hint:** haiku, checked by the Chief

**Copy-from:** the other tests in the same file that wait on `guild today` output (`waitUntil`, `whileVerifierHeld`), and `guild/test/processes.ts` for the harness's time limit.

**Seam:** the test itself, run while the machine is busy. Load comes from running the `runner-parallel` file in 2 or 3 copies at once. Catches: a wait that depends on time or speed rather than on the Runner's state. Misses: other tests that might be load-sensitive but were not seen failing (the Chief runs the full suite once under load to look for them).

- [ ] The test passes 5 times in a row while 2 other copies of the `runner-parallel` file run at the same time
- [ ] It still checks everything it checks today: the Runner line, the Verifier holder, the waiting Ticket, and the state after the run
- [ ] The 60 s per-test limit is unchanged
- [ ] No other test is weakened or skipped
- [ ] `npm test` passes
