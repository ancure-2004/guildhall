# 01: Verifier safety skeleton with the frontend typecheck

**What to build:** the first slice of herald's Verifier, end to end: `./verify` refuses to run anywhere it could touch live data, gives every check a throwaway database and a clean environment, runs one check (the frontend typecheck), writes Evidence, and answers 0, 1 or 2. Every later step adds a check file to this skeleton.

**Project:** herald-agent, on branch `feat/verifier` in its own worktree (`projects/herald-verifier`, cut from herald's `main` HEAD). The Master's own checkout and its uncommitted changes are never touched. The Master merges the PR.

**Role:** Verifier-keeper (built by the Chief in Claude Code with Haiku subagents for this pilot step; the Role still sets which files may change)

**Playbook:** feature

**Blocked by:** none

**Status:** needs-triage (awaiting the Master's approval of the Seam and locked checks)

**Model hint:** haiku, each piece checked by the Chief

**Copy-from:** `guild/test/rail-stop.test.ts` (Home): Seam tests that run a program against a throwaway fixture project and assert only on its exit code, its output and the files it leaves. For running a command with a timeout and collecting its output: `guild/src/hook/lint.ts`.

## Seam

One: **the `./verify` command, run as a program.** Tests copy `verify` and `verifier/` into a temp fixture folder shaped like herald (a `frontend/` with a `package.json` whose `typecheck` script the test controls), run `./verify`, and assert on the exit code, stdout and the Evidence files. No test imports Verifier modules.
- Catches: a wrong exit code, a missing refusal, a secret leaking into a check, missing or eaten Evidence.
- Misses: herald's real frontend and real dependencies. The proof runs below cover those once.

## Locked checks (exact; approved by the Master)

1. **Exit codes:** `0` every check passed; `1` at least one check failed and none could not run; `2` the Verifier or a check could not run (refusal, missing dependency, unknown flag). `2` wins over `1`.
2. **Refusal:** before anything else, exit `2` if `backend/.env` or any `backend/personal_os.db*` file exists in the checkout `verify` lives in. The message names the file and says to run in a clean worktree. The Verifier checks only that the file exists; it never opens, copies or reads it.
3. **Clean environment:** every check runs with only these variables: `PATH`, `HOME`, `LANG`, `TERM`, `TMPDIR`, `CI=1`, `DATABASE_URL`, and the Verifier's own `VERIFY_*`. Nothing else from the caller (no API keys, tokens, `DIRECT_URL`).
4. **Throwaway database:** `DATABASE_URL=sqlite:///<new temp folder>/verify.db` for every check; the temp folder is removed at the end of the run, pass or fail.
5. **Evidence:** in `$VERIFY_EVIDENCE_DIR` if set, else a new temp folder. One `<check>.log` per check (command, exit code, duration, full output) and a `summary.json` (each check's name, status `pass|fail|could-not-run`, exit code, duration; the overall exit code). The last stdout line is `evidence: <absolute path>`. Evidence survives cleanup.

## Acceptance criteria

- [ ] `verify` at herald's root: a tiny shell entry that runs `node verifier/verify.ts "$@"` (Node runs TypeScript directly). Unknown flags exit `2` with a usage line.
- [ ] `verifier/` holds `verify.ts` (runs the checks, decides the exit code), `safety.ts` (refusal, throwaway database, clean environment), `evidence.ts` (Evidence folder, logs, summary), `checks/typecheck.ts`, `README.md` (how to run, exit codes, refusals, Evidence), `tests/`.
- [ ] The `typecheck` check runs `npm run typecheck` in `frontend/`. Exit 0 is a pass; any other exit is a fail, and stdout names the check and its first failing lines. A missing `frontend/node_modules` is could-not-run (`2`), naming `cd frontend && npm ci`.
- [ ] A check is one file exporting a name and a run function; `verify.ts` finds the checks it runs from one list, so step 2 adds a file and one line.
- [ ] `verifier/package.json` and `verifier/tsconfig.json`: strict TypeScript, `erasableSyntaxOnly` (as in the Home's `tsconfig.json`), no runtime dependencies, TypeScript as the only dev dependency. `npm test` in `verifier/` typechecks and runs `node --test`.
- [ ] No file in `verifier/` over 300 lines.
- [ ] Every locked check above has a Seam test.

## Proof (the Chief runs it and records the results in Comments)

1. In the Master's real herald checkout: `./verify` exits `2`, naming `backend/.env` or the database file. (Read-only: the file is only checked for existence.)
2. In the clean worktree after `cd frontend && npm ci`: exits `0`, prints the Evidence path, and `summary.json` and `typecheck.log` exist there.
3. A type error planted in a frontend file: exits `1`, naming the file and line; then the plant is removed and not committed.

## Out of scope

Backend tests, E2E, ports, launching the app, the Feature map, journeys, the load check, network blocking. Installing dependencies (the Runner prepares worktrees on Day 3). The Home's doc-comment lint rule (not ported to herald yet).

## Comments

- Folder is `verifier/`, not `verification/` as first planned: the Verifier-keeper Role's allowed files are `verifier/**`, and the glossary word is Verifier. The root `verify` entry sits outside that Role's files on purpose: Workers can't change how the Gate calls the Verifier.
