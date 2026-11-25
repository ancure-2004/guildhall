# 07: Verifier queue and two Workers

**What to build:** `guild run` starts up to the configured number of Workers at once (2, from `guild.config.json`, together with attempts 3 and turns 40/80), on different queued Tickets. Workers work in parallel; every Gate test step (Seam tests, red-on-base, the Verifier) waits in the Verifier queue, so only one runs at a time on the machine, even across two `guild run` processes. `guild today` shows which Ticket holds the Verifier and which wait. A missing config file means the defaults; a bad one is refused at start.

**Blocked by:** 03

**Status:** proposed, waiting for the Master's approval

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/state.ts` (the private state folder).

**Seam:** `guild run` with three queued Tickets and a fake Verifier that records start and end times. Catches: never more than 2 Workers, never two Verifier runs overlapping, queue shown in today. Misses: real timing on the 8 GB machine.

- [ ] Three queued Tickets: at most two Workers at once; all three finish
- [ ] Recorded Verifier runs never overlap, including from two `guild run` processes
- [ ] Concurrency 1 in the config runs Tickets one by one
- [ ] A queue left by a killed `guild run` does not block the next one
- [ ] `npm test` passes

## Comments

**Added 2026-11-26:** tickets 05-06 landed the Seam tests and red-on-base without the queue; this ticket puts them (and `./verify`) through it.
