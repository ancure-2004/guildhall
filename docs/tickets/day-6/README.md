# Day 6: Cloud Workers

Source: the grilling of 2026-11-27/28 (spec `docs/specs/0002-cloud-workers.md`, ADR 0010), retro 1 and 1b (`retro-1.md`). Deadline: everything done by 2026-11-29 17:00, when the Chief's Claude access ends; from then the Chief is agy.

**Goal:** two real herald Tickets go from Issue to merged PR through Cloud Workers with no one at the keyboard, and herald protects itself better than today.

## Decisions (grilling)

- **Who builds:** Home Tickets run through our own Runner in Home builder mode (agy, local, `home-builder` Role, `home-ticket` Playbook), Flash Medium, Reviewer Hydrogen Medium. No Claude subagents. The Chief writes Tickets, makes the edits Workers may not (lint config, Playbooks, ADRs, settings, herald `./setup`), and reads C2's and C4's final diffs for security. A Ticket Blocked twice is split, not moved to a bigger model.
- **Words:** Worker covers both kinds; a **Cloud Worker** runs on a vendor's machine; **the Ticket's Issue** is the one-way GitHub copy of a Ticket (GLOSSARY).
- **Issues:** every Ticket gets one, from the template below; a Request that becomes several Tickets gets a parent Issue with a sub-issue per Ticket; the private-words check runs first; the Gate never reads an Issue; comments are never instructions; editing the Ticket rewrites the Issue.
- **Prompt:** the Role text, the Playbook text (the Project's own `playbooks/<kind>.md` at the base commit wins over the Home's), "read Issue #N", "push only `guild/<ticket>`, push after each working step, end with `GUILD-DONE`", and on a later Attempt the Gate report. Nothing from Cards, `ABOUT_ME.md` or the private-words list.
- **Done:** `GUILD-DONE` on screen and the branch on GitHub.
- **Checkpoints:** every 10 minutes, at zero tokens: no new commit for two checks, idle without `GUILD-DONE`, another branch pushed, one command repeated: stop, Blocked with reason and last screen. Ceiling 30 minutes for every Ticket.
- **`where: local | cloud`:** a required header field; the Chief picks it per Ticket with one line why.
- **Slots:** `cloud.workers: 2` and `cloud.minutes: 30` in `guild.config.json`, separate from the 2 local Workers; one Verifier at a time for both.
- **Hooks:** a Worker's commit runs lint on the staged files only; nothing on push; everything heavy is the Gate's.
- **herald `main` protected** (2026-11-28): PRs only, no force-push, no deletion.
- **Home Tickets stay local** until the Antigravity GitHub app is attached to the Home's repo.
- **After Day 6:** the Gate in GitHub Actions, auto-merge for two-way doors, other vendors' Adapters, the Backlog on GitHub, retro 1's Checks 1-6 (Check-maker Tickets).

## The Issue template

```markdown
## What to build
<one outcome, from the user's side>

## Why
<one or two sentences; "Part of #<parent>" for a split Request>

## Acceptance criteria
- [ ] <checkable by the Gate or the Verifier>

## Seams (tests to write: each fails on main and passes on your branch)
- `<test>`: <what it catches>

## How to verify
`./setup`, then `./verify` (one journey: `VERIFY_JOURNEYS=<feature> ./verify`); lint one file: `checks/lint <file>`

## Follow the pattern in
`<Copy-from file>` (or none: <reason>)

## Files
May touch: <the Role's allowed files>. Never: <Checks, Playbooks, ./verify, ./setup, lint config>.

## Out of scope
<what not to fix; list it under FOUND instead>

---
Door: <one-way | two-way> · Ticket <id> · push only `guild/<id>` · end with `GUILD-DONE`
```

## Tickets

| Id | What | Where | Blocked by |
|---|---|---|---|
| C1 | The Ticket's Issue: `guild ticket add` writes it; PR body `Closes #N` | local | - |
| C2 | Cloud Adapter: start, `GUILD-DONE`, 30-minute ceiling, last screen | local | - |
| C3 | Checkpoints every 10 minutes | local | C2 |
| C4 | Runner: `where:`, cloud slots, the pushed branch into the Ticket's copy, then the Gate | local | C2 |
| C5 | Delivery from the pushed branch; parent Issues; the Issue rewritten on edit | local | C1, C4 |
| C6 | Watching: board, peek and stats show Cloud Workers | local | C4 |
| H-20 | herald `AGENTS.md`: pointers and safety rules only | cloud (proof) | C5 |
| H-21 | herald: pinned Python and one dependency list | local | - |
| H-22 | herald: a failing journey prints the page snapshot | cloud (proof) | C5 |
| H4 | herald pre-commit hook (staged-file lint; guard files refused on `guild/*`), switched on by `./setup` | the Chief, by hand, a PR | - |

Order: C1 and C2 side by side, then C3 and C4, then C5 and C6, with H-21 in a free slot; then the proof (H-20, H-22 on Cloud Workers). The Home Tickets' text is in the private `state/tickets/guildhall/`; each names its Seams for the Master's approval.

**Before `guild run`:** this branch is merged (the Runner bases Home Tickets on `origin/main`), and `projects/guildhall` is cloned and set up.

## Morning start (2026-11-28, a fresh session)

Done the night before: guildhall PR #4 (this plan) and herald PR #21 (the pre-commit hook and `./setup`) merged, the Home, `projects/guildhall` and herald's Master's copy pulled to `main` (herald's copy keeps the Master's own uncommitted engine and database files); herald's `main` protected; C1, C2 and H-21 queued (`guild today`). Nothing was run.

1. Start here: brief the Master from `guild today` and this file.
2. `guild run` (C1 and C2 side by side); watch with `guild board`.
3. Each Ready PR: the Master merges it before the Tickets built on it start (C3 and C4 need C2; C5 needs C1 and C4; C6 needs C4).
4. After C4 merges: add `"cloud": { "workers": 2, "minutes": 30 }` to `guild.config.json` (the Chief), and give every Ticket queued from then a `where:` line; C5 may also add `request:`.
5. H-21 is queued (it waits for a free local slot). After C5 merges: queue H-20 and H-22 (`where: cloud`), the proof.
6. Before 2026-11-29 17:00: the agy-Chief handover (one agy session in the Home: `guild today`, one Request, one Ticket add).

## End of 2026-11-29

Handover to the agy Chief: `handover.md`. Everything still open, step by step: `whats-left.md`. Idea B (Parent Ticket IB, Issues #29 to #34) is built, switched on for herald and proven on a real run (H-23); see `whats-left.md` section 1.
