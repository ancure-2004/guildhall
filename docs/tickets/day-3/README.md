# Day 3: Runner and Gate

Source: `docs/specs/0001-guildhall-pilot.md` (build order Day 3; stories 19-28, 36-47, 59, 70, 84-86) and a grilling with the Master on 2026-11-25. Read `GLOSSARY.md` (Attempt, Gate, Verifier queue, Blocked) and ADRs 0002, 0003, 0007 and 0008 first.

## Decisions (grilling, 2026-11-25)

- **Who builds:** the Chief in Claude Code, test-first, one ticket per step, each done by a Haiku subagent and checked by the Chief, explained to the Master; the next starts after the Master's OK. Tests run `guild` against a fixture Project and the stub Adapter, so no quota is used; real agy runs only in tickets 02 and 12.
- **Scope:** tickets 01-12. If the day runs long, 05 (no switching checks off) and 10 (fingerprint alarm) slip to Day 4 first. Reviewer, PRs, `guild board`/`peek`/`stats` and eslint are Day 4+.
- **Runner:** `guild run`, in the foreground in a terminal pane; it starts Workers until no queued Ticket is left, then exits. `guild run <ticket>` runs one. Live state in the private `state/`, which `guild today` reads. Nothing runs in the background when the Master didn't start it.
- **Tickets:** the text stays a markdown file in `state/tickets/<project>/` (the Worker reads it, the Master edits it to steer). `guild ticket add <file>` checks its header and adds a Ticket entry to the Backlog; only `guild` changes its state. Header:
  ```
  project: <name>
  role: builder | check-maker | verifier-keeper
  playbook: feature | bug-fix
  model: <agy model>
  door: one-way | two-way
  visual: yes | no
  red-on-base: yes | no
  seam-tests:
    - <one command per Seam test>
  ```
  The header sits between two `---` lines at the top of the file, followed by a `# <title>` line; the file name without `.md` is the Ticket's id. `door` is required (how hard a merge is to take back; the Reviewer may only make it stricter, day-4 ticket 10); `visual` is optional and defaults to no. `seam-tests` is required when `red-on-base: yes`; with `no` it may be listed (the Gate still runs them on the branch) or left out.
- **Gate split (ADR 0007):** the Stop hook keeps the fast checks (allowed files, lint). After the Worker exits, the Runner runs the full Gate on what it left, cheapest first, stopping at the first failure: (1) suppressions, skipped tests, lint config; (2) Seam tests pass on the branch; (3) red-on-base: they fail on the base commit; (4) the Verifier through the Verifier queue. A failure ends the Attempt; the next Attempt is a fresh Worker on the same worktree, prompted with the Ticket and the failure report.
- **Attempts:** 3 per Ticket. A test that passes on the base fails the Attempt ("fix the test"), it does not Block at once. Verifier exit 2: one free re-run of the Verifier only, then Blocked ("the Verifier could not run", the environment's fault). Three failed Attempts: Blocked, worktree kept; if all three failed at red-on-base or the Verifier, flagged as a likely planning mistake.
- **Turn budget:** a warning at 40, at 80 every tool is denied and the Runner stops the process; the Ticket goes straight to Blocked ("too big, split it"), no further Attempt.
- **No switching checks off:** added lines with `noqa`, `type: ignore`, `eslint-disable`, `@ts-ignore`, `@ts-expect-error`, test skips (`pytest.skip`, `xfail`, `it.skip`, `test.skip`, `.only`) and lint config changes are refused unless the Role is Check-maker.
- **FOUND:** each line of a Worker's `FOUND (not fixed)` list becomes a Request tagged with the Project and the Ticket; `[urgent]` sends one desktop notification at once, the rest are counted in the end-of-run notification.
- **Config:** `guild.config.json` in the Home (committed): 2 Workers, 3 Attempts, 40/80 turns. Changing it is the only way to raise concurrency.
- **Shell lockdown (ADR 0008):** Workers run inside `bwrap`, worktree writable, everything else read-only, agy with its own throwaway state folder, network on. Proved first (ticket 02); if agy can't run inside it, the Master is asked before falling back to a command allow-list.
- **After the Gate passes:** until the Reviewer and PRs exist (Day 4), the Ticket is `held` in the Backlog with the note "Gate passed; Reviewer and PR come on Day 4", branch and worktree kept.
- **Project setup:** the Runner has a per-Project setup-command slot, empty by default. herald's (venv, `node_modules`, the `*.egg-info` folder) is filled in on Day 4.
- **Proof:** one tiny real Ticket on a throwaway Project, Flash Low. Real herald Tickets stay on Day 5.
- **Not built:** unmerged worktrees are never deleted automatically (story 28).

## Tickets

01 `guild ticket add` · 02 bwrap trial · 03 thin end-to-end path · 04 Attempts · 05 no switching checks off · 06 Seam tests and red-on-base · 07 Verifier queue and two Workers · 08 turn budget · 09 FOUND filing · 10 fingerprint alarm · 11 real agy in `guild run` · 12 proved end to end.

Frontier at the start: 01 and 02.

## Day 3 closed (2026-11-26)

Tickets 01-12 done on `feat/day-3` (pushed after ticket 11). Built test-first by Haiku subagents, each checked by the Chief with Matt's two-axis review (standards and spec), plus a security review for the Box; tickets 05/06, 07/08 and 09/10 were built in parallel in separate worktrees and merged by the Chief. Groundwork the Chief wrote itself: `guild.config.json` and `guild config`, and the one notification sender. Ticket 12 proved the whole loop on real agy inside the Box (see its Comments).

Beyond the plan, from reviews: Runner locking made race-free, Gate steps time out, a runaway Worker is stopped, Worker output streams to its log, and two security rounds on the Box (`.git` hooks and config read-only, secrets and private folders hidden, symlinks never followed). Incidents, all caught before commit: a builder deleted a still-valid test (restored), one wrote code before tests (reported), and several left test processes running (stopped by the Chief).

Open for Day 4: FOUND filed once per Ticket (from the last Attempt); record each Attempt's tool calls; a faster commit loop (the suite takes ~5 minutes); herald's worktree setup (venv, `node_modules`, `*.egg-info`); then the Reviewer, PRs and the first unattended herald Tickets.
