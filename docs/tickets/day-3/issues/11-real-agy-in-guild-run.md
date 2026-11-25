# 11: Real agy in `guild run`

**What to build:** outside tests, `guild run` starts each Worker with the real agy Adapter inside `bwrap` (ticket 02's launch): `--new-project --agent <role> --model <model> --dangerously-skip-permissions -p "<prompt>"`, the `GUILD_*` badges set, the prompt naming the Ticket file, its Playbook and, on a later Attempt, the failure report. It reads the final message for FOUND, keeps the Worker's log in `state/runs/<ticket>/`, and deletes the agy project file `--new-project` leaves. The stub stays the Adapter in tests.

**Blocked by:** 02, 03

**Status:** proposed, waiting for the Master's approval

**Model hint:** haiku, checked by the Chief

**Copy-from:** ticket 02's launch script; `guild/test/fixtures/stub-adapter.ts` (the Adapter's shape).

**Seam:** the agy Adapter's launch command built and checked against a fake `agy` and fake `bwrap` on PATH that record their arguments. Catches: badges, flags, prompt, log path, project-file cleanup. Misses: agy itself (ticket 12).

- [ ] The recorded `bwrap` and `agy` arguments match ticket 02's proved launch
- [ ] Each `GUILD_*` badge reaches the fake agy
- [ ] A later Attempt's prompt holds the failure report
- [ ] The project file is deleted and the log is in `state/runs/<ticket>/`
- [ ] `npm test` passes

## Comments

**Added 2026-11-26 (review of tickets 05-06):** the Gate's own steps run code the Worker wrote (its Seam tests, those tests on the base checkout, and `./verify`, which runs the Worker's app code), today outside `bwrap` with the Master's permissions. This ticket also runs those steps inside `bwrap` with the same read-only rules as the Worker: writable only the worktree (or the base checkout), the Attempt's Evidence folder and the Attempt's records folder. Acceptance: a Seam test that writes into `$HOME` fails with "Read-only file system" and nothing outside those folders changes.
