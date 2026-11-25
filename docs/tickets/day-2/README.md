# Day 2: herald Verifier

Source: `docs/specs/0001-guildhall-pilot.md`, stories 79-80, and a grilling with the Master on 2026-11-24. Read `GLOSSARY.md` (Verifier, Evidence, Feature map) and ADR 0002 first.

## Decisions so far

- **Who builds:** the Chief, in Claude Code, in small steps. Each step is done by a Haiku subagent and checked by the Chief, then explained to the Master in plain words. The next step starts only after the Master is satisfied.
- **Exit codes:** 0 = everything passed; 1 = the Worker's change broke something (the Gate answers continue, naming what failed); 2 = the Verifier could not run (busy port, missing dependency, no database), which the Worker can't fix, so the Ticket is Blocked with no retry.
- **Shape:** a `verify` script at the Project root plus a Feature map. No agent-facing verification skill for Day 2; the pstack `create-verification-skill` is used for its method (interview the repo, launch, doctor, drive, evidence, cleanup, prove once), not its output.
- **Live data:** the Verifier always makes its own throwaway database and points the app at it through the environment (the environment wins over the Project's `.env`). It refuses to start (exit 2) if anything points at the live database or the live `.env`.
- **Evidence:** written to a folder named by an environment variable; the Runner points it at the Home's private `evidence/<ticket>/`. Run by hand, it uses a temp folder and prints the path. Never inside the Project repo.
- **Feature map:** one entry per user feature: how a user reaches it, which files make it up, which test proves it. The Verifier runs the tests of features whose files changed first; a feature with no proving test is reported as a gap.
- **Scripts judge, agents write:** the Verifier only runs scripts (Playwright, pytest, tsc). Agents may write new journey tests from the Feature map; they never decide a pass.
- **Realistic data:** a scrubbed copy of the live database (read-only copy; every name, phone, email and address replaced), kept only in the Home's private `state/`, refreshed by the Master by hand. The Verifier refuses a copy not marked scrubbed. Used by a separate load check, on demand and before risky merges, not on every Ticket.
- **Nothing real is sent:** the Verifier refuses to run (exit 2) where the Project's live `.env` or live database exists, so it only runs in a clean worktree, and it clears every API-key variable before starting the app. Full network blocking comes with the Runner (Day 3). Features that reach the outside world (outreach) are still checked by the Master by hand; automating them safely is open.
- **Per Ticket:** a fast set under 5 minutes (frontend typecheck, backend tests, E2E tier 1, journeys of features whose files changed). `--full` adds every E2E tier, every journey and the load check. One Verifier runs at a time (the Verifier queue, Day 3).
- **Ports:** herald reads its ports from the environment, with today's numbers as defaults, so the Verifier runs its own copy on free ports beside the Master's running app.
- **Layout:** a tiny `verify` entry plus a `verifier/` folder (the Verifier-keeper Role's allowed files): the runner, safety, Evidence, one file per check in `checks/`, the Feature map, one Playwright journey per feature, and tests for the Verifier itself. A new check is a new file. No file over 300 lines (the Home enforces the same by lint).
- **Steps** (each done by a Haiku subagent, checked by the Chief, explained to the Master; the next waits for the Master's OK), on a herald branch `feat/verifier` the Master merges: 1 safety skeleton with typecheck; 2 backend tests; 3 E2E; 4 ports from env, launch and health check; 5 Feature map seed; 6 first UI journey and changed-feature selection; 7 load check on the scrubbed copy; 8 prove end to end, update the herald Card.

- **Language:** TypeScript, strict, run directly by Node (no build step), standard library only at runtime, like `guild`. `verification/` has its own `package.json` and `tsconfig.json` with TypeScript and eslint as dev dependencies only; its own tests use `node --test`. The Playwright journeys are TypeScript too.

## First real Worker run (H-01, 2026-11-24)

After ticket 03, an agy Builder Worker (by hand, Hydrogen Low by the Master's choice) fixed herald's E2E set-up: one file, one commit, about 4 minutes. The Chief's own `./verify` then passed, with 36 of the 48 quarantined E2E tests recovered; the 12 left need a real AI model. Every PreToolUse call was allowed. Two things it showed: the Stop Rail took mid-run pauses (`fullyIdle: false`, while `./verify` ran in the background) as done claims, fixed in `guild/src/hook/stop.ts`; and the Worker skipped an acceptance criterion it was asked to report on.

## Progress (end of 2026-11-24 session)

- Steps 1-4 done: tickets 01 (safety skeleton, typecheck), 02 (backend tests), 03 (E2E), 05 (launch and `app-health`); ticket 04 (show listed failures) came out of the H-01 run. Next: step 5, the Feature map seed, then the speed-up ticket (D4), then steps 6-8.
- 2026-11-24 later: step 5 done, ticket 06 (Feature map seed, `feature-map` check) on `feat/verifier`, not pushed. Ticket 07 (a known-failing proof is a gap) done. Both pushed.
- D4 (speed-up ticket) dropped by the Master 2026-11-24: with AI calls stubbed a full `./verify` takes about 80 s (backend-tests 48 s, e2e 14 s), well under 5 minutes; choosing tests by changed files is step 6. Reopen with fresh numbers if step 6's journeys make it slow.
- `fix/e2e-seed` moved on top of `feat/verifier` (cde3ec7, pushed): `./verify` exit 0, 30 gaps, 4 of them from known-failing proofs (need a real AI model). Next: step 6.
- herald branches, pushed, not merged (the Master merges): `feat/verifier` (the Verifier), then `fix/e2e-seed` on top of it (H-01's fix plus the shorter known-failures list). Worktrees: `projects/herald-verifier`, `projects/herald-e2e-fix` (both with a backend venv and `frontend/node_modules`).
- Herald Tickets live in `state/tickets/herald/`; H-01's run logs in `state/runs/H-01/`.
- Step 6 done: ticket 08 (first journey, Cmd+K navigation; changed-feature selection; `--full`). The add-lead journey is parked on a herald bug (Request saved). `fix/e2e-seed` moved on top (77c81aa); both pushed.

## Where the session stopped (end of 2026-11-24)

- Next session (2026-11-25): tickets 09 (step 7, load check on generated fake data; rewritten 2026-11-25, the Master dropped the scrubbed copy) and 10 (step 8, proved end to end, Card and AGENTS.md updated), then Day 3.
- The Master merges the herald branches after ticket 10 (`fix/e2e-seed` holds everything).
- herald Requests found today, waiting for the Master: the add-lead 422 bug (unparks `global.lead-add`), the Master's real name hardcoded as the default profile (before open-sourcing), the unreachable Settings page, the problem report with no opener, naming mismatches, unused Cockpit files, the outdated `docs/project-specs.md`.

## Day 2 closed (2026-11-25)

- Steps 7 and 8 done: ticket 09 (load check on generated fake data, fast/slow/broken) and ticket 10 (proved end to end in a fresh worktree; herald Card and AGENTS.md updated).
- The Master merges `fix/e2e-seed` (it holds `feat/verifier`) after reading ticket 10.
- Day 3 inherits: the Gate runs `./verify` in the Worker's worktree with `VERIFY_BASE` = `GUILD_BASE` and `VERIFY_EVIDENCE_DIR` = `evidence/<ticket>/`; exit 1 answers continue with the named failures, exit 2 blocks the Ticket; the Runner sets worktrees up as in the herald Card and must handle the `*.egg-info` folder until herald ignores it; one Verifier at a time (the Verifier queue).

- Merged 2026-11-25 by the Master's word: PR #11 (`feat/verifier`, merge commit 7a4e286) then PR #12 (`fix/e2e-seed`, dc49f68); every commit on both branches co-authored with Claude at the Master's request (a one-off: other commits keep no co-author lines). herald `main` now has the Verifier.
