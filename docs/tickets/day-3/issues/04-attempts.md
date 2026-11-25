# 04: Attempts

**What to build:** a Gate failure ends the Attempt. On Verifier exit 1, the Runner starts a fresh Worker on the same worktree and branch, prompted with the Ticket and the failure report (the Verifier's named failures), up to 3 Attempts; after the third the Ticket is Blocked with the failing Evidence, a one-line diagnosis and its worktree kept. On exit 2, the Runner re-runs only the Verifier once, without a new Worker and without counting an Attempt; a second exit 2 Blocks the Ticket as "the Verifier could not run". The Stop hook's own refusals stay inside the Attempt, as today. The outcome log records each Attempt's exit code.

**Blocked by:** 03

**Status:** done

**Model hint:** haiku, checked by the Chief

**Copy-from:** ticket 03's Runner loop.

**Seam:** `guild run` with the fake Verifier fed a sequence of exit codes. Catches: counting, fresh-Worker prompts, exit-2 retry, Blocked state. Misses: real agy prompts.

- [x] Exit codes 1, 1, 0: three Attempts, Ticket held; the second and third stub Workers received the earlier failure report
- [x] 1, 1, 1: Blocked after three, worktree kept, diagnosis names the last failure
- [x] 2, 0: one Attempt counted, Ticket held; 2, 2: Blocked "the Verifier could not run", no second Worker started
- [x] The outcome-log line lists every exit code in order
- [x] `npm test` passes

## Comments

**Done 2026-11-25** (Haiku subagent, checked by the Chief; Matt's two-axis code review). First a no-behaviour-change split of `backlog.ts` (299 lines) into `backlog.ts` (the Backlog tool), `requests.ts`, `tickets.ts` and `today.ts` (695fdff). Then Attempts: `guild/src/runner-gate.ts` holds the Gate after exit (scope and lint, `./verify`, the one re-run, the Gate report); `runner.ts` loops Attempts. Attempt n's records are `state/runs/<ticket>/attempt-<n>/` (Worker log, Worker state, `gate-report.md`), its Evidence `evidence/<ticket>/attempt-<n>/`. The Adapter gets `GUILD_ATTEMPT` and, from Attempt 2, `GUILD_GATE_REPORT`. Anything but exit 0 or 1 (or a signal) counts as "could not run".

Review fixes: the Blocked reason after the last Attempt names its Evidence folder; AGENTS.md and the glossary updated (Gate report added; Attempt reworded: a Verifier that could not run uses no Attempt). Checked and not a bug: the reviewer thought a fresh Worker is not told to undo a refused file, but the refusal reason it gets says how (`git checkout <base> -- <file>`), and a Worker that never undoes is Blocked after 3 (tested). Left for ticket 06: the "likely a planning mistake" flag.
