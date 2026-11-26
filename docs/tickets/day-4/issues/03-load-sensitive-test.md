# 03: A load-sensitive test

**What to build:** the test "guild today shows which Ticket holds the Verifier and which Tickets wait for it, during the run" (in the `runner-parallel` tests) passes whether or not the machine is busy. On Day 4 it went past the 60 s per-test limit 6 times, each time while two full suites were running side by side. Alone it passes in about 4 s. A test that fails only under load can block a commit or a push for no real reason. Find what it waits on that grows with load, and make it wait on the Runner's own state instead of on time. What the test proves must not get weaker.

**Blocked by:** None (can start immediately)

**Status:** done

**Model hint:** haiku, checked by the Chief

**Copy-from:** the other tests in the same file that wait on `guild today` output (`waitUntil`, `whileVerifierHeld`), and `guild/test/processes.ts` for the harness's time limit.

**Seam:** the test itself, run while the machine is busy. Load comes from running the `runner-parallel` file in 2 or 3 copies at once. Catches: a wait that depends on time or speed rather than on the Runner's state. Misses: other tests that might be load-sensitive but were not seen failing (the Chief runs the full suite once under load to look for them).

- [x] The test passes 5 times in a row while 2 other copies of the `runner-parallel` file run at the same time
- [x] It still checks everything it checks today: the Runner line, the Verifier holder, the waiting Ticket, and the state after the run
- [x] The 60 s per-test limit is unchanged
- [x] No other test is weakened or skipped
- [x] `npm test` passes

## Comments

Done 2026-11-26 (Haiku builder). The load-sensitive part was a race inside the test, not a fixed wait. Which Worker reaches the Gate first (and so the Verifier) is not fixed. Under load H-03 won it in all three copies I ran first, while the test waited for `waiting: H-03` and asserted `Verifier: H-02`, so it waited out its 60 s limit. The `waitUntil` helper also counted 300 polls instead of time, and each poll runs `guild today`, so under load it stretched past the limit. Fix in `guild/test/runner-parallel.test.ts`: the test reads the holder from `guild today` (H-02 or H-03) and checks that the other Ticket waits, so the Runner's own state decides the order; `waitUntil` now bounds its wait by the clock (30 s). The checks are unchanged: the Runner line with both Tickets in flight, the holder, the waiting Ticket, and the state after the run. Proof: 3 copies of `runner-parallel.test.ts` at once, 5 rounds in a row, 15 of 15 runs passed all 6 tests (before the fix, 1 of 3 copies timed out at 60 s on this test). The 60 s limit is unchanged.
