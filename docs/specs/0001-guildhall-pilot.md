---
title: Guildhall pilot - a Home where agent work is cheap, unattended and trustworthy
labels: [ready-for-agent]
status: ready
created: 2026-11-23
---

## Problem Statement

The Master builds several products alone on a Google One AI Pro plan (agy harness) and an 8 GB laptop. The previous setup, firstmate, gave one place to command agents but spent quota on coordination rather than results. An always-awake supervisor re-read a ~9k-word contract on every event, workers ran without a concurrency limit, and one small herald feature consumed about half a week's quota. Skill packs (Matt Pocock's skills, pstack) give good techniques but no environment. Nothing stops an agent from writing weak tests, skipping verification, quietly disabling lint, or drifting from rules written in prose. So the Master either watches every session, which kills throughput, or can't trust the PRs, which kills quality. Building a custom harness is not an option. It's expensive to maintain, and Google bans accounts that use the subscription login in third-party harnesses.

## Solution

Guildhall is a Home repo the Master opens every day. It holds shared skills, Roles, Rails, the Backlog, private Project Cards, and links to every Project, and it runs on official harnesses through thin Adapters (agy first). The Master plans with the Chief, which writes small Tickets with named Seams and locked checks. A Runner script starts up to two headless Workers. When a Worker says it is done, the Gate script runs the Project's Verifier and Seam tests itself, rejects tests that pass on the old code, rejects disabled checks, and lets one Verifier run at a time. A diff-only Reviewer judges what scripts can't. Only then does a script open a PR with Evidence. The Master reviews Evidence, not code, and merges. Every correction becomes a Check, so the environment gets stricter and cheaper each day. The cheapest path for an agent is the correct one.

## User Stories

### Daily use
1. As the Master, I want to open one place every day and reach all my Projects from it, so that I never switch contexts between repos.
2. As the Master, I want the Chief to know my preferences and each Project's private details, so that I don't repeat myself every session.
3. As the Master, I want the Chief to load a Project's details only when I work on that Project, so that tokens aren't spent on irrelevant context.
4. As the Master, I want the Chief's always-loaded instructions capped at about 150 lines, so that every session starts cheap.
5. As the Master, I want to say "tomorrow fix X in herald, and clean the codebase" at the end of the day and have the Chief save each as a Request tagged with its Project (or the Home), so that nothing depends on chat memory.
6. As the Master, I want my Requests saved exactly as I said them and kept separate from Tickets, so that Workers never pick up something vague.
7. As the Master, I want to ask "what's on today?" and see every active Request and Ticket across all Projects in one list, along with the Runner's live state, so that one view tells me where things stand.
8. As the Master, I want to get that same list by typing `guild today` in any terminal, so that checking the day costs no tokens.
9. As the Master, I want the Backlog kept private in the Home rather than in Project repos, so that my plans never leak into open-source repos.
10. As the Master, I want to choose the Chief's model freely in my own session, so that I can spend more only when planning is hard.
11. As the Master, I want a restart of any session to lose nothing, so that closing a terminal is never risky.

### Planning
12. As the Master, I want the Chief to grill me and turn a feature into small vertical-slice Tickets, so that each Worker gets work it can finish within budget.
13. As the Master, I want every Ticket to name its Seams with a one-line note on what each catches, so that tests go where they matter.
14. As the Master, I want to approve Seams and locked checks before any Worker starts, so that my judgment goes in once, cheaply, up front.
15. As the Master, I want behaviour with exact expected values to get a locked Verifier check written at planning time, so that a Worker can't weaken its own acceptance test.
16. As the Master, I want new-UI Tickets to rely on screenshot Evidence I judge, so that work with nothing to point at beforehand still gets checked.
17. As the Master, I want each Ticket to name its Role, its Playbook and a model hint, so that the right Worker and model are chosen without my attention.
18. As the Master, I want related small fixes grouped into one Ticket when they fit the budget, so that Workers don't lose the thread between them.

### Running work
19. As the Master, I want the Runner to start Workers headless on queued Tickets, so that no agent is awake supervising.
20. As the Master, I want at most two Workers running at once during the pilot, so that quota and RAM stay within limits.
21. As the Master, I want to raise concurrency only by an explicit config change, so that autonomy is never granted silently.
22. As the Master, I want each Worker in its own git worktree, so that parallel work never collides in one checkout.
23. As the Master, I want Workers to code in parallel while Verifier runs happen one at a time, so that my 8 GB laptop runs only one copy of an app.
24. As the Master, I want each Verifier run to use a fresh copy of a seed database, so that runs never touch my real data or each other.
25. As the Master, I want to steer a running Worker by editing its Ticket, so that every correction is recorded.
26. As the Master, I want a soft warning at about 40 turns and a hard stop at about 80, with both numbers in config, so that a Ticket that doesn't fit stops early instead of burning quota.
27. As the Master, I want a Worker that hits the hard stop to end Blocked with a status report, so that oversized Tickets get split, not ground through.
28. As the Master, I want unmerged worktrees never deleted automatically, so that no work is lost.

### Roles and Rails
29. As the Master, I want four Roles (Builder, Check-maker, Verifier-keeper, Reviewer), each with about 30 lines of instructions, so that every Worker carries only what its job needs.
30. As the Master, I want each Role's allowed files enforced by a hook, so that restrictions hold even when an agent ignores its prompt.
31. As the Master, I want Builders unable to edit lint config, Checks, the Verifier or Tickets, so that they can't weaken what judges them.
32. As the Master, I want Check-makers unable to edit app code, so that a rule can't be dodged by changing the app.
33. As the Master, I want Verifier-keepers unable to edit app code, and unable to hide a product bug by editing the Verifier, so that a broken product stays red.
34. As the Master, I want the Reviewer to be read-only, so that review never becomes a second implementation.
35. As the Master, I want Workers unable to edit the Backlog, so that they can't change their own acceptance criteria.

### The Gate
36. As the Master, I want the Gate to run the Verifier itself when a Worker says it is done, so that Evidence can't be faked.
37. As the Master, I want pass or fail decided by scripts comparing against expected values, never by a model, so that judging costs no tokens and can't be argued with.
38. As the Master, I want new Seam tests to fail on the base commit and pass on the branch, so that tests that check nothing are rejected automatically.
39. As the Master, I want red-on-base required for bug fixes and Seam Tickets and skipped for pure visual Tickets, so that the rule applies where it means something.
40. As the Master, I want the Gate to reject any diff that adds a lint suppression or changes lint config, unless the Ticket is a Check Ticket, so that Checks can't be switched off.
41. As the Master, I want a quick tier on every attempt (typecheck, unit tests, related E2E scenarios, a browser walk) and a full tier once before the PR, so that retries are cheap and nothing reaches me untested.
42. As the Master, I want a Verifier exit `1` (product failed) to count as one of three attempts and go back to the Worker with the failure, so that Workers fix real problems.
43. As the Master, I want a Verifier exit `2` (couldn't run) retried once by the Runner and never counted against the Worker, so that Workers don't waste attempts on environment failures.
44. As the Master, I want every Verifier step to record the page, API responses and console errors, so that a failure points at the broken layer.
45. As the Master, I want "Seam tests pass, Verifier fails" reported to the Worker as "the bug is between the Seam and the screen", so that it searches a narrow area.
46. As the Master, I want a Ticket that stays `seam-ok / verifier-fail` after three attempts flagged as a likely planning error, so that the Chief fixes the Ticket instead of retrying the Worker.
47. As the Master, I want a Ticket that exhausts its attempts to become Blocked with failing Evidence, a diagnosis and its worktree kept, so that I can decide to split it, escalate the model, or look myself.

### Review and delivery
48. As the Master, I want a diff-only Reviewer on Flash Medium after the Gate passes, so that judgment problems (duplication, naming, wrong layer) are caught cheaply.
49. As the Master, I want the Reviewer to read base standards from the Home plus the Project's own coding standards, so that universal and project-specific taste both apply.
50. As the Master, I want only must-fix findings to block, and only for one round, so that review can't loop and burn quota.
51. As the Master, I want suggestions passed to me as notes on the PR, so that I see them without them blocking.
52. As the Master, I want a script, not an agent, to open the PR with text results and a link to a local Evidence page, so that delivery costs no tokens.
53. As the Master, I want screenshots and recordings stored in the Home's Evidence folder and viewable with lavish-axi, so that I judge visuals without reading code.
54. As the Master, I want a Ticket with an open PR marked Ready and a merged one marked Landed, so that "done" is never ambiguous.
55. As the Master, I want no automatic merging during the pilot, so that merge authority stays mine until trust is earned.

### Watching
56. As the Master, I want `guild board` in a herdr pane on the right, refreshing by itself, so that I see the state of everything beside my Chief chat.
57. As the Master, I want the board to show running Workers (Ticket, Role, attempt x/3, turn x/80), the Verifier queue, today's Ready Tickets with PR links, and Blocked Tickets with one-line reasons, so that one glance tells me what needs me.
58. As the Master, I want `guild peek <ticket>` to show a Worker's live log, so that I can look for mistakes without interfering.
59. As the Master, I want one desktop notification when the last running Worker finishes, so that I'm not pinged per event.
60. As the Master, I want the board and peek to spend zero tokens, so that watching is free.

### Improving the environment
61. As the Master, I want every correction I give to become a Check Ticket where a mechanical fix exists, so that the codebase, not prose, remembers.
62. As the Master, I want Check Tickets to prefer, in order, making the mistake impossible in code, then a lint rule or type, then a test, and prose only as a last resort, so that fixes land at the strongest layer.
63. As the Master, I want every new lint rule to ship with a bad example it flags and a good example it allows, so that rules are proven before they bind.
64. As the Master, I want existing violations of a new rule kept on an allowed list that can only shrink, with Builder cleanup Tickets filed, so that new code complies immediately without a huge Ticket.
65. As the Master, I want lint run on each edited file via a hook during work, and project-wide at the Gate, so that Workers fix problems while they still have the context.
66. As the Master, I want built-in ruff and eslint rules used first, and ast-grep for Project-specific rules, so that custom rules are short and work for Python and TypeScript.
67. As the Master, I want an end-of-day retro where the Chief reads the Runner's outcome log and my corrections, not transcripts, and proposes Check Tickets for my approval, so that improvement is daily and cheap.
68. As the Master, I want a mechanical issue the Reviewer flags twice moved out of the standards file and into a Check, so that the Reviewer stays small and the cheap scripts grow.
69. As the Master, I want the board to suggest raising concurrency when Ready Tickets accumulate with few Blocked and no reverts, while I make the change, so that I climb the trust ladder on evidence.
70. As the Master, I want the Runner's outcome log to record, for every Ticket, its Project, Role, model, turns used, attempts, Verifier exit codes, final state (Ready or Blocked, with reason), Reviewer must-fix count, and later whether it was Landed or reverted, so that the retro, the trust ladder and any public write-up rest on real numbers.
71. As the Master, I want `guild stats` to summarise that log over a period (Tickets Landed, average turns and attempts per Landed Ticket, Blocked rate, revert rate), so that I can see whether the environment is getting cheaper and more trustworthy.

### Staying in scope
84. As the Master, I want a Worker that notices a problem outside its Ticket to list it, not fix it, so that diffs stay small and I decide what gets fixed and when (ADR 0005).
85. As the Master, I want each found problem filed by the Runner as a Request tagged with its Project and the Ticket that found it, with urgent ones notifying me at once, so that the Chief and I can fix critical ones now and batch the rest.
86. As the Master, I want a Worker whose fix needs a file it can't touch to finish Blocked naming that file, never to work around it, so that the codebase doesn't rot into short-term patches.

### Portability and longevity
72. As the Master, I want harness-specific wiring isolated in an Adapter, so that adding Claude Code, Codex, opencode or pi later is one more Adapter, not a rewrite.
73. As the Master, I want skills kept once in the Home and linked into each harness's skill folder, so that there is one copy to maintain.
74. As the Master, I want the skill set kept small, so that skill descriptions don't bloat every session.
75. As the Master, I want Project-specific material (Verifier, lint rules, tests, glossary, coding standards) kept in each Project repo, so that it changes in the same commits as the code it checks.
76. As the Master, I want private Project details (delivery mode, merge setting, current focus, my preferences) only in the Home's Project Card, so that open-source Projects stay clean and nothing is duplicated.
77. As the Master, I want the Home's glossary to hold only environment language and each Project to keep its own, so that neither grows with the other's terms.
78. As the Master, I want the subscription login never placed in a third-party harness, so that my Google account isn't banned.

### herald pilot
79. As the Master, I want herald's Verifier built first, wrapping its existing typecheck, backend tests, 72-scenario E2E runner, UI probes and Playwright recorder, so that the pilot reuses what exists.
80. As the Master, I want herald's Verifier to take its ports and database path from the environment, so that the Runner controls them.
81. As the Master, I want herald's five safety invariants (daily channel limits, do-not-contact, unique delivery keys, single-flight run lock, no hard deletes and append-only rows) turned into Checks early, so that agent mistakes can't cause duplicate or unwanted outreach.
82. As the Master, I want eslint added to herald's frontend, so that TypeScript code has a guardrail like the backend's ruff.
83. As the Master, I want two real queued herald Tickets run through the full loop during the pilot, so that the design is proven on real work.

## Implementation Decisions

- **Shape.** A Home repo with in-Project Checks, not a custom harness (ADR 0001). Official harnesses run it through Adapters, and Rails use each harness's native hooks.
- **Language.** The Runner, Gate, board, peek and hook handlers are one TypeScript command, `guild`, on Node (already installed), with its own tests. It lives in the Home.
- **Coordination.** No supervising agent. The Runner is a script that starts Workers headless (agy print mode) in worktrees, enforces concurrency, keeps the Verifier queue, and records outcomes in an append-only log (ADR 0003). Each log entry carries Project, Role, model, turns, attempts, Verifier exit codes, final state and reason, and Reviewer must-fix count, plus one Attempt record per Attempt (number, turns, how it ended, seconds; day-4 ticket 05). Landed and reverted are appended when they happen. `guild stats` summarises the log; it is the data source for the retro, the trust-ladder suggestion and any public write-up. The Chief is the Master's interactive session and is idle while Workers run.
- **Evidence.** The Gate, not the Worker, produces Evidence (ADR 0002). Scripts decide pass or fail. Red-on-base runs new Seam tests on the base commit (must fail) and on the branch (must pass).
- **Verifier contract.** Each Project's Verifier is a script in the Project repo, wrapped by a short Project-local skill. It has five jobs: launch, health-check, drive behaviour, capture Evidence, clean up. Exit `0` means pass, `1` product failed, `2` couldn't run. It takes ports and database path from the environment, uses a fresh seed database per run, and records page, API responses and console errors per step. It has two tiers: quick (every attempt) and full (once before the PR).
- **Ticket contents.** Acceptance criteria, Seams with one-line notes, locked Verifier checks where values are exact, Role, Playbook, a Copy-from file (the pattern to follow; ADR 0006), model hint, and whether red-on-base applies. Workers can't edit Tickets.
- **Attempts and budget.** Three attempts per Ticket, a soft warning at about 40 turns, a hard stop at about 80. All three are config values tuned after the pilot. Exit-2 runs don't count as attempts.
- **Roles.** Builder, Check-maker, Verifier-keeper and Reviewer, each about 30 lines of instructions plus an allowed-files list enforced by a PreToolUse hook. For agy, Roles are custom agents started with `agy --agent <role>`.
- **Playbooks.** One short file per kind of work in `playbooks/`, starting with feature and bug-fix, adapted from pstack's `poteto-mode` playbooks. The Worker reads only the Playbook its Ticket names (ADR 0004).
- **Rails via agy hooks.** PreToolUse denies edits outside the Role's allowed files and to the Backlog. PostToolUse lints the edited file with terse output. Stop hands completion to the Gate. Hooks register globally or in a workspace's agent hooks file. The Adapter owns that wiring.
- **Reviewer.** Flash Medium, diff only, after the Gate. It reads the Home's base standards plus the Project's coding standards. Must-fix blocks for one round only; suggestions become PR notes. Unrelated changes and workarounds instead of cause fixes are must-fix (ADR 0005).
- **Delivery.** A script opens the PR with gh-axi, with text results and a link to the local Evidence page (lavish-axi). Ready means the PR is open; Landed means merged. No automatic merging in the pilot. A merge-without-Master setting may be enabled per Project later.
- **Concurrency.** Two Workers for the pilot, and one Verifier run at a time, machine-wide.
- **Model routing.** Chief: the Master's choice (Flash Medium, Hydrogen for hard planning). Builders: Flash Low, Flash Medium for multi-file Tickets. Reviewer: Flash Medium. Hydrogen only as escalation for Blocked Tickets.
- **Checks.** Built-in ruff and eslint rules first, ast-grep for custom rules. Each rule has a bad and a good example. Existing violations go on a shrink-only allowed list. Suppressions and lint-config edits are rejected outside Check Tickets.
- **Memory.** The Chief's always-loaded instructions are capped at about 150 lines. The Master's preferences live in the Home, migrated from firstmate's captain file. Project Cards hold private details only and load on demand. The Backlog is one markdown file in the Home, managed through tasks-axi: every item is tagged by kind (request or ticket) and by Project (or home), with tasks-axi states (queued, in flight, done, held, blocked). Only `guild` touches it, and the Chief adds Requests through `guild`. tasks-axi's swappable backends leave room to move off markdown later. `guild today` combines tasks-axi's active items with the Runner's live state.
- **Skills.** One copy in the Home, linked into each harness's global skill folder by the Adapter. Kept small. Project-specific skills live in the Project.
- **Glossaries.** The Home's glossary holds environment terms only. Each Project has its own. In herald, "Lead" is a sales lead, which is why the main agent is called the Chief.
- **Migration.** During the pilot, the Home links to the existing herald clone and firstmate stays installed but unused. After the pilot: move the clones, migrate preferences and the queued herald Tickets, retire firstmate.
- **Found problems.** Workers end with a `FOUND (not fixed)` section, `[urgent]` only for data loss or a broken safety invariant of that Project (listed in the Project's own `AGENTS.md`). The Runner files each item as a Request (Project, finding Ticket), sends one notification at once for urgent items, and counts the rest in the end-of-run notification; the board lists them. Each Role's scope overrides global "fix along the way" instructions. A denied edit is never routed around: the Worker finishes Blocked naming the file (ADR 0005).
- **Build order.** Day 1: skeleton, Chief instructions, herald Card, Backlog, Roles and Playbooks, agy Adapter with Rails. Day 2: herald Verifier, built interactively with the Master watching. Day 3: Runner (including filing FOUND items), Gate, Verifier queue, red-on-base, no-suppression Rail; decide how Workers' shell commands are locked down, since agy's `--sandbox` is not applied to unattended Workers (ticket 12): an exact command allow-list passed through `--settings`, or the Runner wrapping each Worker in `bwrap`. Day 4: herald safety Checks, eslint, base standards and Reviewer; first unattended Tickets. Day 5: two real herald Tickets. Day 6: first retro, tune budgets, board (including found problems). Day 7: buffer and firstmate retirement decision.
- **Who builds.** The Home is built in Claude Code during the trial. herald work runs through agy, so Gemini quota goes to product work.

## Testing Decisions

- **What a good test is.** It checks behaviour through a public interface, never internals. It survives refactors, its expected values come from an independent source, and it isn't tautological.
- **Seam (confirmed by the Master).** There is one: the `guild` command. Runner, Gate, Verifier queue, Rails and board are tested by running `guild` against a fixture Project and a stub Adapter, asserting on exit codes, Ticket states, the outcome log and Evidence files.
  - The fixture Project is a tiny git repo whose fake Verifier exits 0, 1 or 2 on demand, plus Seam tests that pass or fail on the base commit.
  - The stub Adapter "works" a Ticket by applying a canned diff instead of calling agy, so tests use no quota.
  - Rails are tested by sending hook JSON into `guild`'s hook handlers and asserting allow or deny.
- **What the `guild` tests cover.**
  - Red-on-base acceptance and rejection.
  - Exit-1 attempt counting and exit-2 retry without counting.
  - Blocked after three attempts, with the worktree kept.
  - Hard turn stop.
  - Rejection of suppressions and lint-config edits outside Check Tickets.
  - Role file allow-lists and the Backlog write denial.
  - Verifier queue serialization (never two runs at once).
  - Concurrency cap.
  - Ready only after the Reviewer.
  - Shrink-only allowed lists.
- **herald.** herald's Verifier is herald's own seam, in herald's repo, checked by running it against herald. Prior art: herald's 4-tier opaque-box E2E runner and its backend pytest suite with live tests marked and skipped by default.
- **Real agy.** End-to-end runs against real agy happen only on Day 5 (two real Tickets). They are Evidence for the pilot, not part of the automated suite.

## Out of Scope

- Building or forking a harness (Cloudroom-style), and any use of the subscription login outside official harnesses.
- Adapters other than agy (Claude Code, Codex, opencode, pi) during the pilot. Exception: linking the Home's skills into Claude Code, where the Home itself is built.
- CI for herald. It comes later, when herald is in daily use. CI for the full verification tier is the future path off the laptop.
- Automatic merging, and automatic raising of concurrency.
- Outer-loop triggers (Slack, Sentry, issue trackers starting work).
- Formal verification (TLA+, Lean).
- Terminal file-manager setup (yazi plus a herdr layout), parked as a setup task after the pilot.
- Migrating Projects other than herald.
- Quota-remaining display, since agy doesn't expose it reliably.

## Open Questions

Undecided; each names when it must be settled.

- **A Reviewer must-fix: fresh Builder or resumed conversation?** (settle with the Runner, Day 3–4.) The Builder has already stopped when the Reviewer runs: agy gives a Stop hook about 30 s, and the Reviewer is a separate read-only Worker. So the Runner starts a Builder again on the same worktree and branch, which then passes the Rails and the whole Gate again before review round 2. A fresh Builder, prompted with the Ticket plus the must-fix list, is cheaper and keeps the Ticket the only steering (ADR 0003), but it re-reads the files. Resuming the first conversation keeps its memory of the code, but carries its context cost and any wrong turns, and depends on agy supporting resume headlessly. Leaning: fresh.

- **When does "a check changed tracked files" become a failure?** (settle when herald's own Request about its tests writing into the repo is fixed.) The herald Verifier only warns today (Day 2 ticket 02), because herald's backend tests themselves change two tracked files. Once that is fixed, the warning becomes a fail, so a Worker's check run can never leave the repo changed unnoticed. Decided by the Master: it must become a fail.

## Further Notes

- Sources: the Matt Pocock and Lauren Tan (Poteto) livestream "shipping 1,000s of PRs a month" (2026-10-02, via timestamped summaries), pstack (create- and maintain-verification-skill, swarm, tdd), Matt Pocock's Home Repo pattern (2026-11-12), and Matt's `tdd`, `retro` and unreleased `chief-of-staff` skills. Also Cloudroom, studied as a reference and rejected as a base, and reports of Google banning Antigravity accounts.
- Key ideas: trust before parallel; course-correct the environment, not the agent; every correction becomes a Check; the pit of success.
- Glossary: the Home's `GLOSSARY.md`. Decisions: ADRs 0001-0005.
