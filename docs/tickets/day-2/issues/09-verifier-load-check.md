# 09: Load check on a scrubbed copy (step 7)

**What to build:** two pieces.
- **A, the scrubber:** a script the Master runs by hand. It reads herald's live database without changing it, replaces every piece of personal or free text with fake text, marks the copy as scrubbed, and saves it in the Home's private `state/`.
- **B, the `load` check:** in `./verify --full` only, the Verifier copies the scrubbed copy into its throwaway run folder, starts herald on it, and times the main backend calls and screens against fixed limits. It refuses any copy not marked scrubbed.

**Project:** herald-agent, branch `feat/verifier` in `projects/herald-verifier` (then `fix/e2e-seed` is moved on top again). The Master merges.

**Role:** Verifier-keeper (built by the Chief with a Haiku subagent)

**Playbook:** feature

**Blocked by:** 08

**Status:** draft, waiting for the Master's approval of D1-D7, the Seam and the locked checks

**Model hint:** haiku, checked by the Chief

**Copy-from:** `verifier/checks/journeys.ts` and `verifier/herald.ts` (launch herald, run, stop). Tests: `verifier/tests/fixture.ts`.

## What herald has (read 2026-11-24)

- The live database is SQLite, `backend/personal_os.db`, about 300 KB, 18 tables (leads, lead_facts, messages, calls, commitments, outbox, events, terminal_logs, problem_reports, app_settings and others). The Card says: never reset it or point tests at it.
- The Verifier already refuses to run where `backend/personal_os.db` or `backend/.env` exists (ticket 01), so the scrubber cannot live in the run itself; it is a separate, hand-run command.

## Decisions for the Master

1. **Scrub by allow-list, not block-list.** Only columns known to be safe are copied as they are: ids, foreign keys, numbers, dates, stages, statuses, flags. Every other text or JSON column is replaced with generated fake text of similar length (names → `Clinic 0042`, phones → `+91 90000 00042`, messages → lorem text). A new column herald adds later is scrubbed by default, so nothing leaks by being forgotten.
2. **Read-only and outside the repo.** The scrubber opens the live database read-only (`mode=ro`), never writes beside it, and writes the copy only to the Home's `state/herald/scrubbed.db` (gitignored). It refuses an output path inside any git repo.
3. **Marked scrubbed.** The copy gets a table `verify_scrubbed` (date, scrubber version, row counts). The `load` check refuses a database without it (exit 2).
4. **Volume: grow the copy ×20.** The live data is small (300 KB), so timing it proves little. After scrubbing, rows are duplicated with new ids up to ×20, so the check shows how herald copes when the pipeline is twenty times bigger. The factor is a setting.
5. **What is timed:** the backend calls the main screens use (leads list, Kanban data, cockpit state, attention lists, inbox threads, call briefs list), 5 times each after one warm-up; and the first load of the Management Overview and the Leads Table in headless Chrome.
6. **Limits:** median under 500 ms per backend call, under 5 s per screen (warm), on this laptop. A call over its limit fails the check (exit 1) and names it. Every number goes to Evidence, so limits can be tuned with data later.
7. **When it runs:** only with `./verify --full` (before risky merges, by hand or by the Runner). Plain `./verify` never runs it. No scrubbed copy configured (`VERIFY_SCRUBBED_DB` unset or missing): could-not-run (exit 2), naming the scrub command.

## Seam

`./verify --full` run as a program on a fixture copy, with small SQLite files the test writes (with and without the `verify_scrubbed` table) and fake herald servers whose response times the test controls. The scrubber is tested as its own program on a fixture database holding known fake personal data.
- Catches: a non-scrubbed copy refused, the copy never written inside a repo, every non-allow-listed column replaced (no original value survives anywhere in the output file), ×N growth, a slow call failing with its name, could-not-run with no copy.
- Misses: real herald timings. The proofs cover them.

## Locked checks (exact)

1. Scrubber: `verifier/scrub.ts <live db> <out path> [--grow N]`. Opens the input read-only; refuses an out path inside a git working tree; writes the `verify_scrubbed` table; after it runs, no value from a non-allow-listed column of the input appears anywhere in the output file (byte search).
2. `load` runs only with `--full`; without a scrubbed copy it is could-not-run (exit 2) naming the scrub command.
3. A database without `verify_scrubbed` is refused (exit 2).
4. The copy is used from a fresh copy in the run's temp folder; the configured file is never opened for writing.
5. Each timed call over its limit fails `load` (exit 1), naming the call and its median.
6. Evidence: `load.log` with every call's 5 timings and median, the screen timings, the scrubbed copy's date and row counts.
7. Everything the check started is stopped, pass or fail.

## Acceptance criteria

- [ ] `verifier/scrub.ts`, `verifier/checks/load.ts`, the allow-list in its own file.
- [ ] README: how to make or refresh the scrubbed copy, what is kept and what is replaced, the limits, how to run the load check.
- [ ] Every locked check has a Seam test; no file over 300 lines.

## Proof (the Chief runs it, with the Master watching the scrub)

1. The Master runs the scrubber on the live database; the Chief checks the output by eye and by search for a few real clinic names and phone numbers from the live data (none found), and that the live file's modified time is unchanged.
2. `./verify --full` with `VERIFY_SCRUBBED_DB` set: `load: pass`, timings in Evidence.
3. A copy without the marker: refused, exit 2.

## Out of scope

Automatic refresh of the copy; running journeys on the scrubbed copy; tuning herald's speed; network-level blocking (Day 3).
