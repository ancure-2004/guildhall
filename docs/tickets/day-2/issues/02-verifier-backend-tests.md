# 02: Verifier runs herald's backend tests

**What to build:** a second check, `backend-tests`, that runs herald's backend pytest suite inside the Verifier's safety net, plus two additions to that net found while measuring the suite: commands that spend money or quota are replaced by stubs that refuse, and the Verifier reports when a check changed files tracked by git.

**Project:** herald-agent, branch `feat/verifier` in `projects/herald-verifier` (after ticket 01's commits). The Master merges.

**Role:** Verifier-keeper (built by the Chief with a Haiku subagent; the Role sets which files may change)

**Playbook:** feature

**Blocked by:** 01

**Status:** done (on herald branch `feat/verifier`, not merged; the Master merges). Master's decisions 2026-11-24: D1 known-failures list for now, D2 stubs yes, D3 warning now and a fail later (spec Open Questions), D4 speed-up is its own ticket after the Feature map, step 5

**Model hint:** haiku, checked by the Chief

**Copy-from:** `verifier/checks/typecheck.ts` (herald, ticket 01): a check is one file exporting `check`; follow its shape for running a command and building the result. Tests: `verifier/tests/verify.test.ts` and `verifier/tests/fixture.ts`.

## What a clean run showed (2026-11-24, `main`, fresh DB, no secrets)

- 177 selected tests: **7 fail, 170 pass, 224 s** (3 min 44 s).
- One failing test ran the **real `agy` CLI** (herald's AI provider runs whatever `agy` is on `PATH`; its login lives in the home folder, so a clean environment does not stop it). It timed out after 45 s. Any run could spend Gemini quota.
- The run **modified two tracked files** (`engines/dental-batch-recorder/batch.json`, `batch-pipeline-run.json`).
- `requirements.txt` alone can't import the app; `pyproject.toml` lists other packages. A working venv needs both: `python3 -m venv .venv && .venv/bin/pip install -e ".[dev]" -r requirements.txt` in `backend/`.
- Each is filed as a herald Request in the Backlog.

## Decisions for the Master

1. **Known failures (quarantine).** The 7 tests failing on `main` would make every Ticket exit 1, through no fault of its Worker. Proposed: `verifier/known-failures.txt`, one pytest test id per line with the Request it belongs to. A listed test that fails does not fail the check; a listed test that now passes is reported ("remove it from the list"); any unlisted failure fails the check. The list only shrinks: the Gate (Day 3) will refuse a Worker branch that adds a line. Alternative: no list, and herald's 7 tests are fixed before the Verifier is used.
2. **No quota, no money.** Every check runs with a `PATH` whose first folder holds stub `agy`, `gemini` and `claude` commands that print "blocked by verify" and exit 1 at once. herald finds the stub first, so an AI call fails in milliseconds instead of reaching a real model.
3. **Tracked files changed by a check.** The Verifier compares `git status --porcelain` before and after the checks; any difference is printed and written to Evidence as a warning, not a failure (herald's own tests cause it today; its Request will fix that). After the run the Verifier does not restore anything.
4. **Time.** 224 s for this check alone; with ticket 03's E2E tier 1 the fast set will pass 5 minutes. Proposed: accept it for now and record durations in Evidence (already done per check); speeding up (running tests in parallel, or choosing tests by changed files) is a later ticket once the Feature map exists.

## Seam

The same as ticket 01: **`./verify` run as a program** on a fixture copy. The fixture gains a `backend/` with a fake `.venv/bin/pytest` script the test controls (prints pytest-style results, exits 0 or 1), so no real Python or herald code runs in tests.
- Catches: wrong pass/fail mapping, quarantine mistakes, the stub not being first on `PATH`, tracked-file changes going unreported.
- Misses: real pytest behaviour. The proof runs below cover it.

## Locked checks (exact)

1. `backend-tests` runs `backend/.venv/bin/pytest -q -p no:cacheprovider -rf` in `backend/` with the clean environment (the suite's own `pytest.ini` keeps `-m "not live"`).
2. Missing `backend/.venv/bin/pytest`: could-not-run (exit 2), naming the setup command above.
3. Pass/fail: the check passes only when every failing test id is listed in `verifier/known-failures.txt`. An unlisted failure fails it, naming the test id. A listed test that passes is printed as `fixed: <id>; remove it from verifier/known-failures.txt` and does not fail the check. pytest exiting with a code other than 0 or 1 (collection error, crash) fails the check.
4. Stubs: every check's `PATH` starts with a Verifier-made folder holding `agy`, `gemini` and `claude`, each printing `blocked by verify: <name>` to stderr and exiting 1. The folder lives in the run's temp folder and is removed with it.
5. Tracked-file warning: `git status --porcelain` before and after; differences printed as `warning: checks changed tracked files: <paths>` and written to `tracked-changes.txt` in Evidence; the exit code is unchanged.

## Acceptance criteria

- [x] `verifier/checks/backend-tests.ts`, found automatically (no edit to `verify.ts` for the check itself).
- [x] `verifier/known-failures.txt` with the 7 tests from the clean run (10 after proof 1, see Comments), each line `<test id>  # <Request id>`.
- [x] Stub folder and tracked-file warning in the shared code, used by every check.
- [x] `verifier/README.md` updated: the new check, the venv setup command, the quarantine rules, the stubs, the warning.
- [x] Every locked check has a Seam test; no file over 300 lines.

## Proof (the Chief runs it and records the results)

1. Clean worktree: `./verify` exits 0 with both checks passing, the 7 known failures accepted, the tracked-file warning naming the two `engines/` files, and no `agy` process started (the AI test fails fast with "blocked by verify").
2. A test made to fail on purpose in `tests/backend/test_health.py`: exit 1, naming that test id; plant removed.
3. Without `backend/.venv`: exit 2 naming the setup command.

## Out of scope

Fixing herald's failing tests or its side effects (their own Requests), installing the venv (the Runner prepares worktrees), E2E, speed-ups, network blocking beyond the stubs.

## Comments

- **Built** by a Haiku subagent in 8 test-first slices (one commit each), checked by the Chief; 21 Seam tests pass. While proving the stub test red, the subagent ran the real `agy` and `claude` once each with no prompt (about 9 s); the Chief was told and reported it to the Master.
- **Proof 1, first run, found the big one:** with the stubs, the backend suite takes about 68 s instead of 224 s. The difference was herald waiting on real Gemini: three tests (`test_mcp_server.py::test_mcp_log_call_and_activity`, `test_milestone4_ui_invariants_challenger.py::test_manual_reply_logging_multiline_paste_and_suggestions`, `::test_calls_logging_structures_five_sections`) had passed in the morning's baseline run only by calling the real `agy`, so that run spent some Gemini quota. They now fail with `blocked by verify: agy` and are quarantined under the agy Request; the list is now 10. The test id format pytest prints (`test_x.py::test_y`, no `../tests/backend/` prefix) matched the list, which the Spec review had flagged as a risk.
- **Proofs after the fixes:** clean worktree exit 0 (both checks pass, 10 known failures accepted, warning names the two `engines/dental-batch-recorder/` files); a failing test planted in `tests/backend/test_health.py` exit 1, naming `test_health.py::test_planted_by_verifier_proof`; without `backend/.venv` exit 2, naming the setup command. Worktree restored after each.
- **Review fixes:** one pytest argument list (the command string was written twice); headers of `verify.ts` and `safety.ts` name the stubs and the tracked-file watch; `trackedWarning` renamed `writeTrackedChanges` (it writes a file). Not taken: importing `STUB_COMMANDS` into tests (tests never import Verifier modules), splitting `safety.ts` (small), a `Snapshot` type.
- **Gap for Day 3:** the stubs only catch commands found through `PATH`; code calling an absolute path would bypass them (none in herald today). Network blocking with the Runner closes it.
- **Timeout:** a backend suite over 15 minutes is could-not-run (exit 2), so the Ticket goes Blocked instead of looping.
