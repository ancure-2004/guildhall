# 05: Verifier launches herald and checks it is healthy (step 4)

**What to build:** the Verifier starts herald itself, backend and frontend, on free ports, with the throwaway database and the clean environment; waits until both are really ready; checks they answer; captures their logs as Evidence; and stops exactly what it started. A new check, `app-health`, uses it; step 6's UI journeys will reuse the same launch.

**Project:** herald-agent, branch `feat/verifier` in `projects/herald-verifier`. The Master merges.

**Role:** Verifier-keeper (built by the Chief with a Haiku subagent)

**Playbook:** feature

**Blocked by:** 04

**Status:** done (herald `feat/verifier` 085c292, not merged; the Master merges). Approved by the Master 2026-11-24: D1-D5 yes

**Model hint:** haiku, checked by the Chief

**Copy-from:** `verifier/pytest-check.ts` (a check built from settings, spawning with the clean environment). Tests: `verifier/tests/fixture.ts`.

## What herald already allows (read 2026-11-24)

- Backend: started as `backend/.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port <port>` (the port is a command argument); allowed browser origins come from `CORS_ORIGINS` (comma-separated, `backend/app/core/config.py`); allowed hosts already include `127.0.0.1` and `localhost` on any port. Health: `GET /api/health`.
- Frontend: `frontend/node_modules/.bin/next dev --port <port> --hostname 127.0.0.1`; the backend address comes from `NEXT_PUBLIC_API_BASE_URL` (`frontend/src/config/env.ts`). Next reads `frontend/.env*` files from disk by itself.
- The hardcoded 8000/3000/3001 live only in `start.sh`, `frontend/package.json` scripts and the UI probes, none of which the Verifier needs.

## Decisions for the Master

1. **No herald code change for this step.** The Q11 plan was to change herald so ports come from settings; it turns out the Verifier can start herald directly on free ports with settings herald already reads. Your `./start.sh` stays exactly as it is. (The UI probes' hardcoded 3000 matters only in step 6, and is handled there.)
2. **`next dev`, not a production build,** for the fast set: it starts in seconds and compiles a page on its first request; `next build` takes minutes and much more RAM. A production build can join `--full` later.
3. **The demo engine (port 3001) is not started** in this step; a later step starts it if a journey needs it.
4. **More refusals:** `frontend/.env*` and `engines/*/.env*` join the refusal list, because Next would read them from disk and they may hold real keys.
5. **What counts as whose fault:** missing venv or `node_modules`, or no free port: could-not-run (exit 2). The backend or frontend crashing on start, or not becoming ready in time: a fail (exit 1), with the last lines of its log shown, since a Worker's change can break start-up.

## Seam

`./verify` run as a program on a fixture copy. The fixture's fake `uvicorn` and fake `next` are small Node scripts (run with the caller's `node`) that the test controls: serve `/api/health` and `/` on the given port, crash, or hang.
- Catches: wrong readiness wait, wrong exit code for a crash or hang, a server left running, ports or addresses not passed, the new refusals.
- Misses: herald's real start-up. The proof runs cover it.

## Locked checks (exact)

1. Two free ports are chosen per run (ask the system for a free port; never 8000, 3000 or 3001 by default). The backend gets `CORS_ORIGINS=http://127.0.0.1:<frontend port>,http://localhost:<frontend port>`; the frontend gets `NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:<backend port>` and `NEXT_TELEMETRY_DISABLED=1`. Both get the clean environment (throwaway database, AI stubs).
2. Ready means answering: the backend when `GET /api/health` returns 200 (within 60 s); the frontend when `GET /` returns 200 (within 180 s, first compile included).
3. `app-health` passes when both are ready and both answers are 200. A start-up crash or a readiness timeout fails it (exit 1) and shows the last 20 lines of that server's log.
4. Stop: every process the Verifier started is stopped, by the process group it created (never by name), pass or fail, even if a check throws; afterwards both ports are free again.
5. Evidence: `backend.log`, `frontend.log`, and `app-health.log` with each request and its status.
6. Refusal: `frontend/.env*` and `engines/*/.env*` (any file whose name starts with `.env`) refuse the run like `backend/.env`.

## Acceptance criteria

- [x] A shared launch module (start, wait for ready, stop) and `verifier/checks/app-health.ts`, found automatically.
- [x] Checks may now be asynchronous (a check's run can wait); existing checks unchanged in behaviour.
- [x] README updated: the launch, ports, readiness, stopping, the new refusals.
- [x] Every locked check has a Seam test; no file over 300 lines.

## Proof (the Chief runs it)

1. Clean worktree, with the Master's own herald possibly running on 8000/3000: exit 0, `app-health: pass`, both logs in Evidence, and afterwards no Verifier-started process left (checked by its ports) and the Master's own ports untouched.
2. A syntax error planted in `backend/app/main.py`: exit 1, `app-health` fails showing the backend's start-up error; plant removed.
3. A `frontend/.env.local` placed in the worktree: refused, exit 2; file removed.

## Out of scope

Changing `start.sh`, `package.json` scripts or the UI probes; the demo engine; driving any page (step 6); a production build.

## Comments

- **Built** by a Haiku subagent in 8 slices (launch module, `app-health`, async checks, Evidence folder made before checks, fake servers in fixtures), checked by the Chief. It ran no real program and left no fake server running.
- **Three mistakes in this Ticket, found by the real proofs:**
  1. Locked check 6 refused every `.env*` file, including herald's tracked, secret-free `frontend/.env.example`, so `./verify` refused to run anywhere. Templates (`.env.example`, `.env.sample`, `.env.template`) are now allowed; Next never reads them.
  2. Locked check 1's comma-separated `CORS_ORIGINS` crashes herald at start: its settings library parses list settings as JSON before herald's own comma handling runs. The Verifier passes a JSON list; the herald bug is a Request.
  3. The frontend command lacked `--webpack`, which herald's own `dev` script uses; Next 16 then picked Turbopack and refused herald's config. Added.
- **Review fixes (test-first):** a Verifier stopped from outside (SIGINT, SIGTERM, SIGHUP) now stops every server it started at once and exits 2. Before, its `finally` never ran and the servers kept their ports; the red test showed four fake servers left running. Also: an engine folder that is a symlink is checked for `.env` files; "no free port" is could-not-run after 20 tries instead of looping forever; a 200 counts only while the Verifier's own server is alive. One new test raced 1 run in 5 (it read a record the server hadn't written yet); fixed, then 10 runs out of 10 passed. 45 Seam tests pass.
- **Proofs**, with stand-in servers on 8000 and 3000 throughout (still answering afterwards, every time, and no Verifier-started process left): clean worktree exit 0 in 81 s, `app-health` pass in 14 s; a syntax error in `backend/app/main.py` exit 1, every check naming herald's own error; a `frontend/.env.local` refused, exit 2; Ctrl-C during a real run exit 2 with all 3 real server processes stopped.
- **Seen for later:** `next dev` rewrites the tracked `frontend/next-env.d.ts`, so the tracked-file warning now names it too (it was already modified in the Master's own checkout).
