# 02: No stray test processes

**What to build:** a test run leaves nothing behind. On Day 3, builders several times left stub Workers and Runner processes running after the tests ended, and the Chief had to stop them by hand on an 8 GB machine. Every process a test starts is stopped when that test ends, whether it passed, failed or timed out, along with its whole process group. Every test file also gets a hard time limit, so a hung test fails with a clear message instead of hanging the run.

**Blocked by:** None (can start immediately)

**Status:** done

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/test/harness.ts` (the shared test helpers that start `guild` and stub Workers; the cleanup belongs there, so each test file does not need its own), `guild/test/runner-hard-stop.test.ts` (stopping a whole process group).

**Seam:** a test that uses the harness to start a stub Worker that never exits, then ends the test early (once by failing, once by timing out). Catches: a child process or process group still alive after the test ends, a hung test that never fails. Misses: processes that a test starts without using the harness (the review checks that new tests use it).

- [x] A stub Worker or `guild run` started through the harness is gone, with its process group, after its test ends, whether the test passed, failed or timed out
- [x] A test that hangs fails after the time limit with a message naming the test, and the run continues
- [x] After a full `npm test`, no process started by the run is still alive (the Seam test checks this by process id)
- [x] Every existing test that starts processes goes through the harness
- [x] `npm test` passes

## Comments

Done 2026-11-26 (Haiku builder). Built in `guild/test/processes.ts` (re-exported by the harness): every process a test starts through the harness carries `HARNESS_TEST_TAG`, which its children inherit (Workers and Gate steps too, since only `GUILD_` and `VERIFY_` keys are stripped). `test` (from the harness) sets a 60 s limit per test (`HARNESS_TEST_TIMEOUT_MS` overrides it) and an `after` hook that stops every process with the test's tag, its descendants and their process groups; node runs that hook on timeout too. A process exit or SIGINT/SIGTERM sweeps what the run still holds. The sweep reads `/proc`, so it is Linux-only: elsewhere it finds nothing. The Seam is `guild/test/stray-processes.test.ts`, which runs `guild/test/fixtures/stray-processes-fixture.ts` (not `*.test.ts`, so the suite skips it) as a child `node --test` and checks by pid. 37 test files moved onto the harness `test`; spawn and spawnSync call sites route through `startProcess` and `runSync`. The 60 s limit needs no npm-script change. `npm test` on the builder's worktree: 287 pass, 0 fail (run 2); run 1 had one timeout in runner-parallel under load from another builder's suite.

Review fixes 2026-11-26: runSync gets a 30 s default timeout and SIGKILL; each run tags its processes with a random nonce, so a stale tag with the same pid is not swept; SIGINT/SIGTERM sweep, then re-raise the signal instead of exiting 128+n; alive and until live in processes.ts (harness re-exports them; runner-setup no longer re-exports); a lint rule (`no-restricted-imports`, paths in eslint.config.js) keeps test files on the harness's test, startProcess and runSync, with examples in checks/harness-only-rule.test.ts; the Seam also runs `guild run` through the harness with a hung stub Worker, failing and timing out, and checks the Runner and the Worker's process group by pid; listFiles in commit-loop asserts the command's status; the quick set is `runner*` and `rail-*`, measured 1m37s while another run was going, 70 s alone (the Chief, quiet machine); full `npm test`: 305 pass, 0 fail, 6m24s; no HARNESS_TEST_TAG process left.
