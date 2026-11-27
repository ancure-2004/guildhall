# Day 5: finish what earlier days asked for, then the missing commands, then herald unattended

Source: the Master's decisions at the close of Day 4, 2026-11-27. Day 5 must be finished the same day it starts.

**This is a starting list, not the plan.** The Master grills the Day 5 plan at the start of the Day 5 session (the grilling skill). Write the tickets from that grilling, not from this page; keep the order below unless the grilling changes it.

**This is a starting list, not the plan.** The Master grills the Day 5 plan at the start of the Day 5 session (the grilling skill). Write the tickets from that grilling, not from this page; keep the order below unless the grilling changes it.

## The Master's order (do not reorder without asking)

1. **First: every open Request from earlier days.** Run `guild today` for the live list. As of the close of Day 4:
   - **Home:**
     - The Gate re-runs the Project's `./setup` (or proves its installed tools unchanged) before `./verify`.
     - The PR screenshot table lists Playwright's HTML-report copies.
     - A later `guild run` re-marks an already-Blocked Ticket as "stopped while in flight".
     - Keep the private things in a separate private repo. The Master said "later, when everything is complete": do it last in this step, and ask him first.
   - **herald (as Guild Tickets through the Runner where they fit; the Chief writes each Ticket and the Master approves its Seams):**
     - Its own tests write to the live database.
     - Its backend tests call the real agy CLI.
     - Its backend tests change tracked files. The Verifier now puts them back (herald PR #13); fix the cause.
     - Two dependency lists disagree.
     - Its backend tests fail on main in a clean worktree.
     - The backend crashes on a comma-separated CORS_ORIGINS.
     - Adding a lead fails (422).
     - The Settings page.
     - The problem report modal has no opener.
     - The UI naming mismatches. The profile menu part is fixed by PR #16; check the rest.
     - Cockpit files nothing imports.
     - `docs/project-specs.md` describes an old layout.
     - **The Master's real name is hardcoded as the default operator profile.** Replace it with a neutral default. It is already in public history, so this stops new exposure only.
     - Won and lost leads mixed up.
     - The leads list.
     - The autopilot journey's screenshot is taken before the charts load.
     - The Master also has to decide what to do about the clinic data in herald's public repo; ask him.
2. **Then the commands and the extra Home work:**
   - `guild board`, `guild peek` and `guild stats` (the spec's user stories).
   - The test diet from ADR 0009 "Next": lint rules for the safe doors (git only through `git-safe.ts`, processes only through the exec and Box modules, `gh` only from delivery), then remove the tests those rules make redundant, with the Master approving the list first.
3. **Last: herald's first unattended Tickets:** its safety Checks (the AGENTS.md §2 invariants) and eslint, written with their Seams once the above is done.

## How Day 5 is built (decided)

- **Home tickets:**
  - Claude subagents via `/mattpocock-skills:implement`, which the Master types for each ticket.
  - Sonnet for anything touching the Runner, delivery or security; Haiku for small ones.
  - Use agy cloud agents only if the day falls behind.
  - Every ticket gets the standards and spec reviews, plus a security review when it touches the Box, the Rails, delivery or secrets.
  - Builders share one checkout: tell each one to stage only its own files by name.
- **Push:** after every two finished tickets. The pre-push full suite takes about 6 minutes in 4 shards.
- **herald Tickets** run through the real Runner:
  - Builder model `gemini-4-hydrogen-low` (the Master's choice on Day 4); Reviewer `gemini-4-hydrogen-medium`.
  - Delivery opens the PR; the Master merges, or says "merge" and the Chief merges with a merge commit, never a squash.
  - `guild today` marks merged PRs Landed.
- **The Chief merges PRs only on the Master's word.** He gave it for `feat/day-4` and for herald PRs #13-#16.
