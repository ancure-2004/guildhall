---
title: Cloud Workers - the same Tickets and Gate, run on vendor cloud machines
labels: [ready-for-agent]
status: ready
created: 2026-11-28
---

## Problem Statement

The pilot (spec 0001) runs every Worker on the Master's 8 GB laptop, two at a time. On Day 5 the Chief drove agy cloud agents by hand: they freed the laptop and survived its crash, but they sat outside the Runner (no outcome lines, no Attempts), and their branches needed the Chief to clone, verify and review each one. Every guard that keeps a local Worker honest (the Box, the Rails, the Roles and Playbooks on disk) is missing on a cloud machine, which sees only the Project repo.

## Solution

The Runner starts Cloud Workers like local ones. Each Ticket gets a GitHub Issue that the Worker reads; the Cloud Worker pushes its Ticket's branch, the Runner watches its pushes, and the same Gate, Reviewer and delivery judge it on the laptop. The Project protects itself (protected `main`, lint on commit, pointers in its `AGENTS.md`), because the Gate is the only guard the cloud leaves us (ADR 0010).

## User Stories

1. As the Master, I want a Ticket to say `where: local | cloud`, required, so that every choice of machine is deliberate and visible when I approve Seams.
2. As the Master, I want cloud and local slots counted separately in `guild.config.json` (cloud 2 to start), so that I raise cloud work with one edit.
3. As the Master, I want the Runner to start a Cloud Worker with no human, so that cloud work is unattended like local work.
4. As the Master, I want every Ticket written out as a GitHub Issue from a fixed template (what to build, why, acceptance criteria, Seams, how to verify, Copy-from, files allowed and refused, out of scope), so that any Worker, ours or a vendor's, has the whole task in one place.
5. As the Master, I want a Request that becomes several Tickets to get a parent Issue with one sub-issue per Ticket, so that one Issue always means one Worker and one PR.
6. As the Master, I want the private-words check run over every Issue before it is created, so that a public Project's Issues never leak private material.
7. As the Master, I want the Ticket file to stay the only source of truth, with the Issue rewritten when I edit the Ticket and its comments ignored, so that no one can steer a Worker through GitHub.
8. As the Master, I want the Gate to read allowed files, Seams and door from the Ticket file, never the Issue, so that a Worker cannot loosen its own criteria.
9. As the Master, I want a Cloud Worker to push only `guild/<ticket>`, and the Project's `main` protected, so that nothing reaches `main` without my merge.
10. As the Master, I want a Cloud Worker to push after every small working step and end with `GUILD-DONE`, so that the Runner sees progress and knows when it is done.
11. As the Master, I want the Runner to check a Cloud Worker every 10 minutes at zero tokens and stop it on a bad signal (files outside its Role, another branch, idle waiting for a human, one command repeated, no new commit for two checks), Blocked with the reason and the last screen, so that a stuck Worker stops early.
12. As the Master, I want 30 minutes as the ceiling for every Cloud Worker Attempt, so that silent tokens are never spent for long.
13. As the Master, I want a failed Gate's report typed into the Cloud Worker's open conversation for the next Attempt, and a fresh Cloud Worker on the same branch only if that conversation died, so that retries keep the Worker's setup and memory.
14. As the Master, I want the Gate to fetch the pushed branch into a fresh copy and run exactly the local Gate on it, so that cloud and local work are judged the same.
15. As the Master, I want delivery to open the PR from the pushed branch only when its commits are the ones the Gate checked, so that nothing slips in after the Gate.
16. As the Master, I want the PR to say `Closes #N` and the merged PR to close the Issue, so that GitHub and `guild today` agree on Landed.
17. As the Master, I want `guild board`, `guild peek` and `guild stats` to show Cloud Workers (commits as progress, outcome lines like local ones), so that I watch cloud work for free.
18. As the Master, I want the Role and Playbook text sent in the Cloud Worker's prompt, and a Project's own `playbooks/<kind>.md` (read at the base commit) to win over the Home's, so that each Project can tune its Playbooks and the cloud still gets them.
19. As the Master, I want no Worker Role able to edit Playbooks, Checks, `./verify` or `./setup`, enforced at the Gate and by the Project's own pre-commit hook on `guild/*` branches, so that a Worker cannot rewrite what guides or judges it.
20. As the Master, I want hooks a Worker meets on commit to lint only the staged files, and no hook on push, so that small pushes stay fast as the Project grows.
21. As the Master, I want the Project's `AGENTS.md` to hold pointers (setup, verify, lint one file, Feature map, glossary) and its safety rules, never commands that start servers, so that the one file every Cloud Worker loads steers it right.
22. As the Master, I want a failing Verifier journey to print the page's accessibility snapshot, so that a Worker reads the real page instead of guessing locators.

## Implementation Decisions

- ADR 0010 holds the reasons. The Cloud Adapter has three actions, start, done and follow-up; the agy one drives `agy --remote-agent --mode auto --prompt-interactive` under a pseudo-terminal the Runner owns.
- The Issue template is fixed (Day 6 README). Issues and PRs go through the delivery modules, the only ones lint lets call `gh`.
- Config: `cloud.workers` (2) and `cloud.minutes` (30) in `guild.config.json`; checkpoints every 10 minutes.
- Home Tickets stay local until the Antigravity GitHub app is attached to the Home's repo.
- Build order and Tickets: `docs/tickets/day-6/README.md`.

## Testing Decisions

- The seam stays the `guild` command (spec 0001). A stub cloud Adapter, like the stub Adapter, "works" a Ticket by pushing a canned branch to a bare origin and printing `GUILD-DONE`, so no test uses quota; the stub `gh` records Issue and PR calls.
- Real Cloud Workers run only in the proof (two herald Tickets), as Evidence, not in the suite.

## Out of Scope

The Gate in GitHub Actions; auto-merge; other vendors' Adapters; the Backlog on GitHub; Issues opened by others starting work (spec 0001's outer loop); Cloud Workers for Home Tickets.
