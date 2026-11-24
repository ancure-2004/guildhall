# 03: Verifier runs herald's E2E tests

**What to build:** a third check, `e2e`, that runs herald's 4-tier E2E suite inside the Verifier's safety net, sharing one known-failures list with `backend-tests`, and counting crashed set-ups and skipped tests as failures unless listed.

**Project:** herald-agent, branch `feat/verifier` in `projects/herald-verifier` (after ticket 02). The Master merges.

**Role:** Verifier-keeper (built by the Chief with a Haiku subagent)

**Playbook:** feature

**Blocked by:** 02

**Status:** ready-for-agent (approved by the Master 2026-11-24: D1 (a) quarantine the 48 now and fix herald's seed and fixture as the first real herald Builder Ticket; D2-D5 yes)

**Model hint:** haiku, checked by the Chief

**Copy-from:** `verifier/checks/backend-tests.ts` (ticket 02): same shape; its known-failures handling moves to a shared module both checks use. Tests: `verifier/tests/backend-tests.test.ts`, `verifier/tests/fixture.ts`.

## What a clean run showed (2026-11-24, `main`, fresh DB, no secrets, AI stubs on)

- All 4 tiers, 72 tests: **24 pass, 2 fail, 46 error** (crash in set-up), 0 skipped, **26 s**. Tier 1 alone: 15 s. Nothing tried to reach `agy`.
- One chain causes all 48: on a fresh database the demo seed creates no leads (the 2 failures, "Must contain seeded clinic leads"), so the shared `dental_lead` fixture in `tests/e2e/conftest.py` creates one, without the `hustle_id` the lead schema requires since 2026-11-21 (the 46 errors, HTTP 422). The suite most likely passed only against the live database, which had real leads.
- herald's E2E fixture skips a test when its endpoint returns 404 ("pending backend implementation"), so a missing feature would look like a skip, not a failure.
- The runner `tests/e2e/runner.py` passes only arguments starting with `-` to pytest; `-p no:cacheprovider` must be written `-pno:cacheprovider`.

## Decisions for the Master

1. **48 broken tests.** (a) Build the check now with the 48 quarantined, and make fixing the seed and the fixture the first real herald Builder Ticket: the Verifier then shows the fix by reporting `fixed: <id>` for each one. (b) Fix herald first, then build the check. (c) Quarantine and leave the fix for later.
2. **Set-up crashes count as failures** (pytest `ERROR` lines are matched against the list like `FAILED` ones).
3. **Skips count as failures unless listed**, so a 404 "pending" skip can't hide a missing feature. Today there are none.
4. **All four tiers on every Ticket:** 26 s is cheap, so there is no tier-1-only fast set for E2E; `--full` is not needed for it.
5. **One known-failures list for both checks.** E2E ids start with `tests/e2e/`, backend ids don't, so they can't collide.

## Seam

The same: **`./verify` run as a program** on a fixture copy. The fixture gains a fake `tests/e2e/runner.py`, run by the fake venv's `python`, which the test controls (prints pytest-style `FAILED`, `ERROR`, `SKIPPED` summary lines and exits 0 or 1).
- Catches: wrong mapping of failures, errors and skips; quarantine mistakes; `E2E_BASE_URL` reaching the suite.
- Misses: real pytest output. The proof runs cover it.

## Locked checks (exact)

1. `e2e` runs `backend/.venv/bin/python tests/e2e/runner.py -rfEs -pno:cacheprovider` from herald's root with the clean environment.
2. Missing `backend/.venv/bin/python`: could-not-run (exit 2), naming the same setup command as `backend-tests`.
3. Every `FAILED`, `ERROR` and `SKIPPED` summary line is a non-passing test id; the check passes only when every one is listed in `verifier/known-failures.txt`. Listed ids that passed print `fixed: <id>; remove it from verifier/known-failures.txt`. Exit codes other than 0 or 1 fail the check. The parsing and the list live in one shared module used by both checks.
4. `E2E_BASE_URL` never reaches the suite (the allow-list already drops it; a Seam test proves it), so E2E can never run against a live server.

## Acceptance criteria

- [ ] `verifier/checks/e2e.ts`, found automatically.
- [ ] Shared known-failures module; `backend-tests` uses it with no change in behaviour (its tests still pass).
- [ ] `verifier/known-failures.txt` gains the 48 E2E ids (per decision 1), each with `rq-herald-e2e-suite-is-broken-on-a-fresh-da-51`.
- [ ] README updated: the new check, errors and skips counted, one list.
- [ ] Every locked check has a Seam test; no file over 300 lines.

## Proof (the Chief runs it)

1. Clean worktree: exit 0, all three checks pass, 48 E2E known failures accepted.
2. A failing E2E test planted on purpose: exit 1, naming its id; plant removed.
3. `E2E_BASE_URL=http://127.0.0.1:9` set by the caller: the run is unchanged (no connection attempt; same result as proof 1).

## Out of scope

Fixing herald's seed or fixture (decision 1), speeding up, UI probes, launching the app.
