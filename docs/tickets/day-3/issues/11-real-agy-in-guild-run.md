# 11: Real agy in `guild run`

**What to build:** outside tests, `guild run` starts each Worker with the real agy Adapter inside `bwrap` (ticket 02's launch): `--new-project --agent <role> --model <model> --dangerously-skip-permissions -p "<prompt>"`, the `GUILD_*` badges set, the prompt naming the Ticket file, its Playbook and, on a later Attempt, the failure report. It reads the final message for FOUND, keeps the Worker's log in `state/runs/<ticket>/`, and deletes the agy project file `--new-project` leaves. The stub stays the Adapter in tests.

**Blocked by:** 02, 03

**Status:** done

**Model hint:** haiku, checked by the Chief

**Copy-from:** ticket 02's launch script; `guild/test/fixtures/stub-adapter.ts` (the Adapter's shape).

**Seam:** the agy Adapter's launch command built and checked against a fake `agy` and fake `bwrap` on PATH that record their arguments. Catches: badges, flags, prompt, log path, project-file cleanup. Misses: agy itself (ticket 12).

- [x] The recorded `bwrap` and `agy` arguments match ticket 02's proved launch
- [x] Each `GUILD_*` badge reaches the fake agy
- [x] A later Attempt's prompt holds the failure report
- [x] The project file is deleted and the log is in `state/runs/<ticket>/`
- [x] `npm test` passes

## Comments

**Added 2026-11-26 (review of tickets 05-06):** the Gate's own steps run code the Worker wrote (its Seam tests, those tests on the base checkout, and `./verify`, which runs the Worker's app code), today outside `bwrap` with the Master's permissions. This ticket also runs those steps inside `bwrap` with the same read-only rules as the Worker: writable only the worktree (or the base checkout), the Attempt's Evidence folder and the Attempt's records folder. Acceptance: a Seam test that writes into `$HOME` fails with "Read-only file system" and nothing outside those folders changes.

**Done 2026-11-26** (Haiku subagents, checked by the Chief; Matt's two-axis review plus a security review; two security rounds). `adapters/agy/worker.ts` is the default Adapter: it copies only agy's small settings (`config`, `bin`, `settings.json`, `installation_id`) into a throwaway folder, runs `agy --new-project --agent <role> --model <model> --dangerously-skip-permissions -p "<prompt>"` inside the Box, and deletes the copy (the Runner also deletes it after a kill). `guild/src/sandbox.ts` is the one place that builds a Box, for the Worker and for the Gate's Seam tests, red-on-base and `./verify`. Tests run the Gate's Box with the real `bwrap`; agy is faked (no quota).

Security, found by the Chief and the reviews and fixed with a failing test first each: the Project's `.git/hooks`, `config`, `info` and each worktree's `config.worktree` are bound read-only (git would run a planted hook or config outside the Box); secret-looking env vars and `SSH_AUTH_SOCK` are dropped; `~/.ssh`, `~/.gnupg`, cloud and GitHub credentials, and the Home's private folders (`backlog/`, `cards/`, `state/`, `evidence/`, `projects/`, `ABOUT_ME.md`, `.env`) are hidden inside the Box, with only the Ticket's own files bound back; the Runner never follows a symlink a Worker committed; a shell command naming the turn counter is denied; the Rails are rewritten before every Attempt; Seam tests can't write Evidence. Known limit: agy needs its own login files, so a Worker can read those.

Incident: the builder first deleted a still-valid test ("nothing queued") along with the one made obsolete by design; the safety system flagged it, the Chief had it restored before anything was committed.
