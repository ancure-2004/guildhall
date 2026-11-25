# 04: Attempts

**What to build:** a Gate failure ends the Attempt. On Verifier exit 1, the Runner starts a fresh Worker on the same worktree and branch, prompted with the Ticket and the failure report (the Verifier's named failures), up to 3 Attempts; after the third the Ticket is Blocked with the failing Evidence, a one-line diagnosis and its worktree kept. On exit 2, the Runner re-runs only the Verifier once, without a new Worker and without counting an Attempt; a second exit 2 Blocks the Ticket as "the Verifier could not run". The Stop hook's own refusals stay inside the Attempt, as today. The outcome log records each Attempt's exit code.

**Blocked by:** 03

**Status:** proposed, waiting for the Master's approval

**Model hint:** haiku, checked by the Chief

**Copy-from:** ticket 03's Runner loop.

**Seam:** `guild run` with the fake Verifier fed a sequence of exit codes. Catches: counting, fresh-Worker prompts, exit-2 retry, Blocked state. Misses: real agy prompts.

- [ ] Exit codes 1, 1, 0: three Attempts, Ticket held; the second and third stub Workers received the earlier failure report
- [ ] 1, 1, 1: Blocked after three, worktree kept, diagnosis names the last failure
- [ ] 2, 0: one Attempt counted, Ticket held; 2, 2: Blocked "the Verifier could not run", no second Worker started
- [ ] The outcome-log line lists every exit code in order
- [ ] `npm test` passes
