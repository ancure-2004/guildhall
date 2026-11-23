# 06: Sweep the text rules for ones that can move up a layer

**What to build:** ADR 0006 says every rule lives at the strongest layer that can hold it, and the retro asks of each rule "can it move up a layer?". The retro isn't running yet (it needs the Runner's outcome log), so this ticket does one sweep by hand: every rule written as prose in `AGENTS.md`, `roles/*.md`, `playbooks/*.md` and `CODING_STANDARDS.md`, with the layer it could move to and what it is waiting on. The retro starts from this list.

Layers, strongest first (ADR 0006): **L1** the code's shape · **L2** lint, types, tests, Checks, the Verifier · **L3** Rails and the Gate · **L4** the Reviewer · **L5** Role and Playbook prose, skills · **L6** `CODING_STANDARDS.md`.

**Blocked by:** 01

**Status:** done

**Model hint:** opus

- [x] Every prose rule listed once, with its target layer and what it waits on
- [x] Rules already held at L1-L3 listed, so nobody re-does them
- [x] Rules that can move now marked, for the Master to pick

## Already hard (no move needed)

| Rule | Where it is held |
|---|---|
| Stay in your Role's allowed files; Check-maker never touches app code; Reviewer is read-only | L3 PreToolUse Rail + Gate diff check |
| When a Check fails, fix the code, never the Check | L3 Rail denies lint config and `checks/` to Builders |
| Each edited file is linted as you go | L3 PostToolUse Rail |
| Workers never write the Backlog | L3 Rail (file and shell) |
| A Worker's own "it passes" is never Evidence | L3 Gate records it as a claim (test in `rail-stop.test.ts`) |
| Home: tests go through the `guild` seam; one writer per durable file; doc comments only; no inline lint config | L2 lint, with examples in `checks/` |
| Home: new commands add a file | L1 commands folder |

## Can move now (nothing missing)

| # | Rule (where written) | Today | Move to | How |
|---|---|---|---|---|
| N1 | Chief's instructions about 150 lines; Roles about 30 lines; Playbooks about 20 lines (`AGENTS.md`, spec stories 4 and 29, ADR 0004) | L5 prose | L2 | A Check test with the caps. Roles are at 29-30 lines today, so the cap bites on the next added line |
| N2 | Every local lint rule has bad and good examples in `checks/` (`eslint.config.js` header) | L5 prose | L2 | A Check test: each local rule and each restricted-imports/syntax rule in `eslint.config.js` is named in some `checks/*.test.ts` |
| N3 | "`guild` is the only way into the Backlog; a Rail denies direct edits" (`AGENTS.md`) | **Not held for the Chief**: Rails run only in Worker folders, and the Home has no Claude Code hook | L3 | A Claude Code PreToolUse hook in the Home's `.claude/settings.json` that denies Edit/Write and shell commands naming `backlog/`, with a message naming `guild request add`. Until then `AGENTS.md` overstates it |
| N4 | Committed files carry no names, clients, prices or settings from the private paths (`AGENTS.md` Privacy) | L5 prose; only paths are held (`.gitignore`) | L2 | The pre-commit hook scans staged files for words listed in a gitignored private list (for example Project and client names), and refuses with the file and line |

## Waits on the Gate

| # | Rule (where written) | Move to | Note |
|---|---|---|---|
| G1 | New Seam tests fail on base and pass on the branch (Builder, both Playbooks) | L3 | Red-on-base; already marked "Enforced (Gate)" in the Playbooks but not built |
| G2 | No lint suppressions (`noqa`, `eslint-disable`, `type: ignore`) unless a Check Ticket (Playbooks) | L3 for Projects | The Home already has it at L2 (`noInlineConfig`); for a Project, a Gate diff check, or the Project's own lint where it has one (e.g. ruff `PGH004`) |
| G3 | Locked Verifier checks keep their exact values (Verifier-keeper) | L3 | Gate compares the Ticket's locked values to the Verifier on the branch |
| G4 | Existing violations go on a shrink-only allowed list (Check-maker) | L3 | Gate: an allowed list may only shrink, except in the Check Ticket that creates its rule |
| G5 | Bug-fix: commit the failing test before the fix, so history shows red then green (bug-fix Playbook) | L3 | Gate: some commit on the branch has the new test failing |
| G6 | Commit after each small step; never squash (all Roles) | L3, weak | Gate can check the base is an ancestor and there is more than one commit; low value |

## Waits on the Runner

| # | Rule | Move to | Note |
|---|---|---|---|
| R1 | End with a `FOUND (not fixed)` section (all Roles, ADR 0005) | L3 | Runner parses it; a missing section is recorded in the outcome log |
| R2 | Must-fix blocks a Ticket for one round only (Reviewer) | L1 | Runner's loop allows one review round |
| R3 | Finish Blocked when out of attempts or turns (all Roles) | L1 | Runner sets the budget and records the stop |
| R4 | Read only the Playbook your Ticket names (all Roles) | L1, partial | Runner puts the Role and that one Playbook in the prompt; reading more stays possible |

## Waits on the Verifier or a Ticket command

| # | Rule | Move to | Note |
|---|---|---|---|
| V1 | Verifier exit codes 0 pass, 1 product failed, 2 could not run; ports and DB from env; fresh seed DB (Verifier-keeper) | L2 | A contract test of the Verifier, written with herald's Verifier on Day 2 |
| T1 | A Ticket names one Role, one Playbook, Seams with a line each, a Copy-from file, a model hint (`AGENTS.md`, spec) | L1 | The future `guild ticket add` refuses a Ticket missing a field |

## Project-side Checks (a Check-maker Ticket per Project)

| # | Rule | Move to | Note |
|---|---|---|---|
| P1 | No swallowed errors (Builder "fix causes, never symptoms") | L2 | The Project's lint (eslint `no-empty`, ruff `S110`/`BLE001`); the rest of that rule stays with the Reviewer |

## Stays as text (judgement; the Reviewer holds it)

- Change behaviour, change every statement of it (`CODING_STANDARDS.md` 1).
- Glossary terms in prose (`CODING_STANDARDS.md` 2). A Check for `_Avoid_` words was considered: too many fair uses (ADRs naming rejected options, Claude Code's own "subagent"), so not worth its allowed list yet.
- agy claims point to `adapters/agy/FACTS.md` (`CODING_STANDARDS.md` 3): a claim can't be told from a mention by a script.
- Fix causes, never symptoms, beyond swallowed errors; keep the change to the Ticket; Seam tests check behaviour, not code (Builder, Reviewer, ADR 0005).
- Read nothing else by default (all Roles).
- Move a Day 2+ piece from the stub list in the same commit (`AGENTS.md`).

## Comments

- Built 2026-11-24: N1 `checks/size-caps.test.ts` (AGENTS.md 150, Roles 30, Playbooks 22 lines); N2 `checks/rules-have-examples.test.ts` (each Home rule enabled for `guild/src/cli.ts`, `adapters/agy/install.ts` or `guild/test/cli.test.ts` is named in a checks/ test; a rule scoped to other files would need a new target there); N3 ticket 07; N4 ticket 08.
- Swept 2026-11-23 by the Chief. Next: the Master picks which of N1-N4 to build now; G, R, V and T items are folded into the tickets that build the Gate, Runner, Verifier and Ticket command.
