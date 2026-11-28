---
title: Parent Tickets - planned work in two levels, Tickets sized and checked before a Worker starts
labels: [needs-triage]
status: draft
created: 2026-11-28
---

## Problem Statement

The first real day of the Home (Day 6) ran about a dozen Ticket tries to land four PRs. Most Blocks were not the Workers' fault:

- Tickets named files the Role denies, files only a lint door may change (git, `gh`, processes, durable writes), or files already at the 300-line limit. Workers stopped correctly and the Attempts were spent.
- Tickets were sized by features, not turns: three hit the 80-turn hard stop. One had finished all its work and its tests passed, but had not committed; the Runner Blocked it as "too big" without the Gate ever looking.
- A Blocked Ticket could not be tried again under its id, so retries became new Tickets (`C2-1b`, `C2-1c`, `C2-1d`), each with a new Issue and new Backlog lines.
- The Chief's own share of a piece of work (delivery code, lint config) sat inside Worker Tickets, unseen until a Worker hit it.
- Two Tickets editing the same file were kept apart only by the Chief remembering to.
- A Project's `./verify` was never run inside the Box before its first Ticket; four Home bugs surfaced one Ticket at a time.
- Network blips in a boxed `./setup` Blocked three Tickets.

## Solution

Planned work has two levels. A **Parent Ticket** is a whole bug or feature: why, what done means as a whole, and its children. It is never run. Each child **Ticket** is one Worker's turn and one kind of work, or marked as the Chief's. Tickets name the files they touch; `guild ticket add` checks them for free against the Role, the lint doors and the line limit; the Runner keeps two Tickets that touch the same file apart. Work is not thrown away at the turn limit: Workers commit after each step, the Gate judges what is in the copy at the hard stop, and an Attempt that made progress gets a bigger budget. A Blocked Ticket is retried under its own id (ADR 0011).

## User Stories

1. As the Master, I want each Request planned as a Parent Ticket with its children listed, so that I see the whole piece of work, the Chief's part included, in one place.
2. As the Master, I want a Parent Ticket to become a parent Issue and each child a sub-issue, so that GitHub shows the same tree.
3. As the Chief, I want child ids to read `<parent>.<n>` (`C2.1`, `C2.2`), so that a name says what the work is and never how many times it was tried.
4. As the Chief, I want a Ticket header to say `who: worker | chief` and `kind: build | tests | docs | refactor`, so that every child is one kind of work by one doer.
5. As the Chief, I want a Ticket header to list `touches:` (the files it will change or create), so that the checks and the Runner know its footprint.
6. As the Master, I want `guild ticket add` to refuse a Worker Ticket whose `touches:` include a file its Role denies, a lint door file, or a file already at 280 lines or more, naming the file and the reason, so that a bad Ticket costs nothing.
7. As the Master, I want `guild ticket add` to refuse a Ticket whose "Follow the pattern in" file is missing or whose Seam test file already exists on `main`, so that every Seam can fail on the base.
8. As the Chief, I want a size rule printed by `guild ticket add` when a Ticket breaks it (more than one new source file plus its test, more than 3 files touched, more than 5 acceptance criteria), so that I split before a Worker starts.
9. As the Master, I want the Runner never to run two Tickets whose `touches:` overlap at the same time, so that ordering does not depend on the Chief's memory.
10. As the Master, I want Workers told to commit after every working step, so that a stop costs only the last step.
11. As the Master, I want the Gate to judge what is in the Ticket's copy when a Worker hits the hard stop, so that finished but uncommitted work is not thrown away; "too big, split it" is said only when the Gate fails too.
12. As the Master, I want an Attempt that hit the turn limit after committing progress to give the next Attempt a bigger budget (80, then 100, then 120), and a Gate failure to retry at the first budget, so that quota goes to work that is moving.
13. As the Chief, I want `guild ticket retry <id>` to put a Blocked Ticket back in the queue under its own id and its own Issue, the try counted in its records, so that retries leave no new names.
14. As the Master, I want a boxed `./setup` that fails with a network error retried once before it Blocks, so that a blip does not cost a Ticket.
15. As the Chief, I want `guild project check <name>` to run the Project's `./setup` and `./verify` inside the Box once, so that a Project's environment is proved before its first Ticket.
16. As the Master, I want `guild today` and `guild board` to show children under their Parent Ticket, so that I read progress by piece of work.

## Implementation Decisions

- A Parent Ticket is a file in `state/tickets/<project>/` with `kind: parent` and a `children:` list; `guild ticket add` on it creates the parent Issue and no Backlog run entry. A child names it with `parent: <id>`.
- Child Tickets keep today's fields plus `who`, `kind`, `touches`, `parent`. A `who: chief` Ticket is never picked by the Runner; the Chief closes it with a note when done.
- The checks in stories 6 to 8 live in one module next to `guild/src/ticket.ts`, reading the Role JSON, the door lists exported by `eslint-doors.js` and `eslint.config.js`, and line counts at `main`.
- Retry: the Ticket's copy is deleted (as `guild ticket close` does) and the Backlog entry goes back to queued; `issue.json` stays, so the same Issue is closed by the eventual PR.
- Turn budget: `turns.stop` becomes a list in `guild.config.json` (`[80, 100, 120]`); the Runner moves to the next entry only after a hard stop whose Attempt left a commit.
- Network retry: a setup failure whose last output matches npm's or pip's network errors is retried once after 30 s.
- Who builds: stories 9, 11, 12, 14 and 15 change the Runner, whose tests start the real Box, which cannot start inside the Gate's Box on this laptop; those children are `who: chief`, built by hand with the full suite before push. The others are Worker Tickets.

## Testing Decisions

Each child names its Seam. Runner children are tested through `guild run` with the stub Adapter, as today; checks and retry through `guild ticket add` and `guild ticket retry` as subprocesses.

## Build order (one Parent Ticket, P1)

| Id | What | Who | Touches (main files) |
|---|---|---|---|
| P1.1 | This spec, ADR 0011, glossary entries | chief | docs |
| P1.2 | Header fields `who`, `kind`, `touches`, `parent`; dotted ids | worker | `guild/src/ticket.ts`, a new test |
| P1.3 | Add-time checks (stories 6-8) | worker | a new `guild/src/ticket-checks.ts`, a new test |
| P1.4 | `guild ticket retry <id>` | worker | `guild/src/tickets.ts`, a new `guild/src/ticket-retry.ts` |
| P1.5 | Gate at the hard stop (story 11) | chief | `guild/src/runner-ticket.ts` |
| P1.6 | Turn budget grows after progress (story 12) | chief | `guild/src/config.ts`, Runner |
| P1.7 | `touches:` keeps Tickets apart (story 9) | chief | `guild/src/runner-pool.ts` |
| P1.8 | Setup network retry (story 14) | chief | `guild/src/runner-steps*.ts` |
| P1.9 | Playbooks: commit after every step (story 10) | chief | `playbooks/` |
| P1.10 | Parent Issue and sub-issues (story 2) | chief | `guild/src/delivery-issue.ts` |
| P1.11 | `guild project check` (story 15) | chief | Runner steps |
| P1.12 | Children under parents in today and board (story 16) | worker | `guild/src/today.ts`, `guild/src/board-data.ts` |

P1.5 to P1.9 first: they save the most quota. C3 to C6 are then rewritten as Parent Tickets.

## Out of Scope

The Gate in GitHub Actions (would let Workers build Runner children); Backlog on GitHub; automatic splitting of a Ticket by a model.
