# 07: Verifier queue and two Workers

**What to build:** `guild run` starts up to the configured number of Workers at once (2, from `guild.config.json`, together with attempts 3 and turns 40/80), on different queued Tickets. Workers work in parallel; every Gate test step (Seam tests, red-on-base, the Verifier) waits in the Verifier queue, so only one runs at a time on the machine, even across two `guild run` processes. `guild today` shows which Ticket holds the Verifier and which wait. A missing config file means the defaults; a bad one is refused at start.

**Blocked by:** 03

**Status:** done

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/state.ts` (the private state folder).

**Seam:** `guild run` with three queued Tickets and a fake Verifier that records start and end times. Catches: never more than 2 Workers, never two Verifier runs overlapping, queue shown in today. Misses: real timing on the 8 GB machine.

- [x] Three queued Tickets: at most two Workers at once; all three finish
- [x] Recorded Verifier runs never overlap, including from two `guild run` processes
- [x] Concurrency 1 in the config runs Tickets one by one
- [x] A queue left by a killed `guild run` does not block the next one
- [x] `npm test` passes

## Comments

**Added 2026-11-26:** tickets 05-06 landed the Seam tests and red-on-base without the queue; this ticket puts them (and `./verify`) through it.

**Done 2026-11-26** (Haiku subagent in its own worktree, built in parallel with ticket 08, merged by the Chief; Matt's two-axis review; fixes by a follow-up builder). Groundwork by the Chief: `guild.config.json` and `guild config` (`guild/src/config.ts`). The Runner is now non-blocking: `runner.ts` (command, one Runner claimed atomically), `runner-pool.ts` (up to `workers` Tickets at once), `runner-ticket.ts` (one Ticket), `runner-queue.ts` (the Verifier queue: a lock file created atomically, released only by its owner, a stale one taken over), `process-group.ts` (every Worker, Seam test and `./verify` runs in its own process group, stopped on Ctrl-C). Decision: a second `guild run` refuses while one runs, so "machine-wide" holds without cross-Runner coordination. Review fixes: the claim and the lock are race-free and never read half-written; each Gate step that runs Project code times out after 30 minutes (a timed-out `./verify` counts as "could not run").
