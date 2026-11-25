# 03: Thin end-to-end path

**What to build:** `guild run` takes the one queued Ticket, marks it in flight, makes a worktree and branch for it from the Project's main branch, runs the Project's setup command (empty by default), writes the Worker hooks into it, starts the Adapter (the stub in tests), then runs the Gate's Verifier step (`./verify` with `VERIFY_BASE` = the base commit and `VERIFY_EVIDENCE_DIR` = `evidence/<ticket>/`). Exit 0: the Ticket is `held` with the note "Gate passed; Reviewer and PR come on Day 4". One line goes to the outcome log (Project, Role, model, Attempts, Verifier exit codes, final state and reason). While it runs, `guild today` shows the Runner and the Ticket live instead of "Runner: not running". `guild run <ticket>` runs just that Ticket; `guild run` with nothing queued says so and exits 0.

**Blocked by:** 01

**Status:** done

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/gate.ts` (the Gate entry point); tests: `guild/test/harness.ts`, `guild/test/fixtures/stub-adapter.ts`.

**Seam:** `guild run` against a fixture Project with the stub Adapter and the fake Verifier. Catches: worktree, branch, hooks, Verifier env, final state, outcome log, today's live state. Misses: real agy (ticket 11).

- [x] A queued Ticket whose stub diff passes ends `held` with the note, its branch holding the diff, and one outcome-log line
- [x] The fake Verifier sees `VERIFY_BASE` and `VERIFY_EVIDENCE_DIR`, and Evidence lands in `evidence/<ticket>/`
- [x] The worktree has the Worker hooks file and it is not in `git status`
- [x] `guild today` shows the Runner running with the Ticket in flight, and "not running" after
- [x] The worktree is kept after the run
- [x] `npm test` passes

## Comments

**Done 2026-11-25** (Haiku subagent, checked by the Chief; Matt's two-axis code review, then one round of fixes). `guild/src/runner.ts` (the flow), `runner-steps.ts` (git, setup, running programs), `runner-state.ts` (the Runner's one writer: `runner.json`, `outcomes.jsonl`, logs). Choices made in building: worktree `projects/<project>--<ticket>` on branch `guild/<ticket>` from `main`; an existing worktree or branch Blocks, never reused; the setup slot is `state/projects/<project>.json` (`{"setup": [argv]}`); the Adapter is `$GUILD_ADAPTER` (none: `guild run` refuses); Backlog holds: `parked` = Gate passed, `captain` (the Backlog tool's word for waiting on the human) = Blocked; the Backlog tool refuses `( )` in a hold reason, so they become `[ ]`.

Review fixes: a Ticket left in flight by a killed Runner is Blocked at the next `guild run`; a failed Backlog write no longer stops the queue; the Worker, setup and Verifier get none of the Runner's `GUILD_*`/`VERIFY_*` env, only their own; Tickets queued during a run are picked up; `guild today` checks the pid really is guild and shows the start time. AGENTS.md and the glossary's Blocked updated.

For later tickets: `backlog.ts` is at 299 lines, so Ticket-state code moves out before it grows; the Worker runs as a blocking call and its log is written at the end (ticket 07 needs it non-blocking, `guild peek` needs a live log).
