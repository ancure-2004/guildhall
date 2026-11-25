# 03: Thin end-to-end path

**What to build:** `guild run` takes the one queued Ticket, marks it in flight, makes a worktree and branch for it from the Project's main branch, runs the Project's setup command (empty by default), writes the Worker hooks into it, starts the Adapter (the stub in tests), then runs the Gate's Verifier step (`./verify` with `VERIFY_BASE` = the base commit and `VERIFY_EVIDENCE_DIR` = `evidence/<ticket>/`). Exit 0: the Ticket is `held` with the note "Gate passed; Reviewer and PR come on Day 4". One line goes to the outcome log (Project, Role, model, Attempts, Verifier exit codes, final state and reason). While it runs, `guild today` shows the Runner and the Ticket live instead of "Runner: not running". `guild run <ticket>` runs just that Ticket; `guild run` with nothing queued says so and exits 0.

**Blocked by:** 01

**Status:** proposed, waiting for the Master's approval

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/gate.ts` (the Gate entry point); tests: `guild/test/harness.ts`, `guild/test/fixtures/stub-adapter.ts`.

**Seam:** `guild run` against a fixture Project with the stub Adapter and the fake Verifier. Catches: worktree, branch, hooks, Verifier env, final state, outcome log, today's live state. Misses: real agy (ticket 11).

- [ ] A queued Ticket whose stub diff passes ends `held` with the note, its branch holding the diff, and one outcome-log line
- [ ] The fake Verifier sees `VERIFY_BASE` and `VERIFY_EVIDENCE_DIR`, and Evidence lands in `evidence/<ticket>/`
- [ ] The worktree has the Worker hooks file and it is not in `git status`
- [ ] `guild today` shows the Runner running with the Ticket in flight, and "not running" after
- [ ] The worktree is kept after the run
- [ ] `npm test` passes
