# 02: No stray test processes

**What to build:** a test run leaves nothing behind. On Day 3, builders several times left stub Workers and Runner processes running after the tests ended, and the Chief had to stop them by hand on an 8 GB machine. Every process a test starts is stopped when that test ends, whether it passed, failed or timed out, along with its whole process group. Every test file also gets a hard time limit, so a hung test fails with a clear message instead of hanging the run.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/test/harness.ts` (the shared test helpers that start `guild` and stub Workers; the cleanup belongs there, so each test file does not need its own), `guild/test/runner-hard-stop.test.ts` (stopping a whole process group).

**Seam:** a test that uses the harness to start a stub Worker that never exits, then ends the test early (once by failing, once by timing out). Catches: a child process or process group still alive after the test ends, a hung test that never fails. Misses: processes that a test starts without using the harness (the review checks that new tests use it).

- [ ] A stub Worker or `guild run` started through the harness is gone, with its process group, after its test ends, whether the test passed, failed or timed out
- [ ] A test that hangs fails after the time limit with a message naming the test, and the run continues
- [ ] After a full `npm test`, no process started by the run is still alive (the Seam test checks this by process id)
- [ ] Every existing test that starts processes goes through the harness
- [ ] `npm test` passes
