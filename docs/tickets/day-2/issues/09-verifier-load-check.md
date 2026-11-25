# 09: Load check on generated fake data (step 7)

**What to build:** two pieces.
- **A, the fake-data generator:** a script that fills a throwaway herald database with invented, realistic data: thousands of clinics across every stage, with facts, message threads, calls, commitments, outbox items and events. Nothing comes from the Master's real data.
- **B, the `load` check:** in `./verify --full` only, the Verifier generates that data into its own throwaway database, starts herald on it, and times the main backend calls and screens against fixed limits.

**Project:** herald-agent, branch `feat/verifier` in `projects/herald-verifier` (then `fix/e2e-seed` is moved on top again). The Master merges after ticket 10.

**Role:** Verifier-keeper (built by the Chief with a Haiku subagent)

**Playbook:** feature

**Blocked by:** 08

**Status:** done (herald `feat/verifier` 96da891, not pushed, not merged). Approved by the Master 2026-11-25 (rewritten: a fake-data generator replaces the scrubbed copy; D5 two limits, three results, the Master's idea)

**Model hint:** haiku, checked by the Chief

**Copy-from:** `verifier/checks/journeys.ts` and `verifier/herald.ts` (launch herald, run, stop); `backend/app/seed.py` (how herald seeds its hustles and stages through its own models). Tests: `verifier/tests/fixture.ts`.

## What herald has (read 2026-11-25)

- SQLite through SQLAlchemy models in `backend/app/models/entities.py`: 18 tables (hustles, stages, leads, lead_facts, packages, messages, tracking events, commitments, outbox, jobs, smart_views, objections, runs, availability, problem_reports, calls, terminal_logs, app_settings).
- `backend/app/seed.py` seeds hustles and stages at start-up; sample leads only with `SEED_SAMPLE_DATA=true`. The Verifier's own database therefore starts with no leads.
- The Master's live database is about 300 KB. It is never read by this ticket.

## Decisions for the Master

1. **Generated, never copied.** The data is invented by a script; the Master's live database is never opened. Names look like `Verifier Clinic 0042`, phones like `+91 90000 00042`, messages are short made-up sentences. No step for the Master.
2. **Written with herald's own models, in Python.** The generator is a Python script, `verifier/seed/generate.py`, run with herald's backend venv. It calls herald's own `seed_initial_data` first, then adds rows through herald's models, so a column herald adds or renames is caught at once (the generator fails loudly) instead of silently writing wrong data. This is the Verifier's one Python file; everything else stays TypeScript.
3. **Size and shape:** a size setting, default 2,000 leads, spread over every stage, each with 2-5 facts, 0-12 messages, 0-3 calls, 0-2 commitments; plus outbox items, tracking events, terminal logs and a few runs. The default is about 7 times the Master's real volume today. Same seed number, same data: two runs produce identical databases, so timings compare fairly.
4. **What is timed:** the backend calls the main screens use (leads list, Kanban data, cockpit state, attention lists, inbox threads, call briefs list), 5 times each after one warm-up; and the first warm load of the Management Overview and the Leads Table in headless Chrome.
5. **Two limits, three results (the Master's idea, 2026-11-25).** Each call and screen has a **target** (500 ms per backend call, 5 s per screen) and a **hard limit** (10 s per backend call, 30 s per screen). The check keeps waiting past the target up to the hard limit, so it always learns the real time:
   - **fast:** within the target.
   - **slow:** over the target but answered before the hard limit. It works, but it is slow, and the report names it with its real time, so we know exactly which part needs work. Reported, not a fail (we do not know herald's normal speed yet); making slow a fail is a later choice for the Master once the numbers are in.
   - **broken:** no answer by the hard limit, or an error answer. A fail (exit 1), naming the call or screen.
   Every number goes to Evidence, sorted slowest first.
6. **When it runs:** only with `./verify --full` (before risky merges). Plain `./verify` never runs it. It uses its own throwaway database, separate from the other checks.
7. **Later use (not this ticket):** the same generator can fill the database for journeys that need data, such as the Kanban drag journey.

## Seam

`./verify --full` run as a program on a fixture copy, with a fake generator and fake herald servers whose response times the test controls. The real generator is tested on its own against a temporary SQLite file with herald's real models (the backend venv), checking row counts, every stage used, and that two runs with the same seed are identical.
- Catches: `load` only in `--full`, a fast, a slow (reported, passing) and a broken (failing) call, each named with its time, a generator failure being could-not-run or fail as decided below, Evidence written, everything stopped.
- Misses: real herald timings. The proofs cover them.

## Locked checks (exact)

1. Generator: `backend/.venv/bin/python verifier/seed/generate.py <sqlite path> [--leads N] [--seed S]`. Refuses any path that is not inside the run's temp folder or a path given by a test (never `backend/personal_os.db`, never inside the repo). Prints the row count per table.
2. `load` runs only with `--full`.
3. The generator failing (for example a model change it does not know) fails `load` (exit 1) with its error, since a Worker's change to herald's models can cause it. A missing backend venv is could-not-run (exit 2), as for backend-tests.
4. Each call and screen gets one result: fast (median within its target), slow (median over the target, every try answered within the hard limit) or broken (a try with no answer by the hard limit, or a non-2xx answer). Slow is listed under "Slow" with its real median and never changes the status; broken fails `load` (exit 1), naming the call or screen. Targets and hard limits live in one file.
5. Evidence: `load.log` with the generator's row counts, then every call and screen sorted slowest first, each with its result, 5 timings and median.
6. Everything the check started is stopped, pass or fail.

## Acceptance criteria

- [x] `verifier/seed/generate.py`, `verifier/checks/load.ts`, the call list and limits in one file.
- [x] README: what the generator makes, how to run it by hand, the limits, how to run the load check.
- [x] Every locked check has a Seam test; no file over 300 lines.

## Proof (the Chief runs it)

1. `./verify --full` on a clean worktree: `load: pass`, row counts and timings in Evidence; the Master's own herald untouched.
2. The generator run twice with the same seed: identical databases.
3. A planted slow call (a `time.sleep(1)` in one route, worktree only): `load` passes and lists that call under Slow with about 1 s; a planted 15 s sleep: `load` fails, naming it broken; plants removed.

## Out of scope

Copying or scrubbing the Master's real data; seeding the journeys' database (a later ticket); tuning herald's speed; network-level blocking (Day 3).

## Comments

- **Built** by two Haiku subagents in parallel, checked by the Chief: the generator (`verifier/seed/*.py`, herald's own models, 2,000 leads and about 30,000 rows in under 4 s, same seed same data, lead 1 always busy) and the check (`checks/load.ts`, `load-limits.ts`, `load/judge.ts`, `load/calls.ts`, `load/screens.load.ts` with its own Playwright config). Timed GETs only; `/api/leads/{id}/call-brief` left out because it can call the AI.
- **Found in herald:** the won/lost stage mix-up (stage ids 7/8 hardcoded the wrong way round in entities.py, cockpit_service.py, agents.py), saved as a Request; the leads list is slow at 2,000 leads and cockpit-state writes on a GET, saved as a Request.
- **A flaky test fixed:** the process-group test checked a killed child the instant after SIGKILL; it now waits up to 2 s.
- **Review fixes (test-first), 8 findings:** the generator writes only inside the system temp folder (the old check only refused this worktree, so another herald clone or the home folder was allowed); a broken call fails even when the screens also broke; screen timings are honest (the Leads Table was timed including a whole Overview load and idle waits: 5.4 s before, 0.94 s after); screens.json written after each screen; a warm-up failure is named; one guaranteed busy lead for the inbox and calls timings; a scaled-limits test setting is printed when used; a generator refusal is could-not-run. 177 Verifier tests pass, three runs in a row.
- **Proofs (after the fixes):** `./verify --full` exit 0 in 2 min 25 s, `load: pass (5 fast, 2 slow)`: leads list 1.51 s and cockpit-state 0.52 s slow, Overview 3.42 s, Leads Table 0.94 s, the rest fast. The generator twice with the same seed: identical databases (same dump hash). A 1 s sleep in the messages route and a 15 s sleep in the calls route: exit 1, `broken: GET /api/leads/1/calls (no answer within 10 s); 3 fast, 3 slow`; plants removed.
