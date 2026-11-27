# Day 5: finish the Home, then herald's must-fix findings

Source: the Master's grilling at the start of Day 5, 2026-11-27 (spec `docs/specs/0001-guildhall-pilot.md`, stories 56-60 and 71; ADR 0009 "Next"). Day 5 ends the same day: no new Ticket starts after 12:30 AM; everything is committed, pushed and in PRs by 1:00 AM.

## Decided in the grilling

- **Order:** the Home first. herald's must-fix findings from earlier days run on agy cloud agents and never take Claude build time. herald's unattended Tickets (safety Checks, eslint) may slip to Day 6.
- **Throughput:** at most 5 agents at once: 2 Claude subagents (`/implement`, as before) on Home tickets, 3 agy cloud agents.
- **Cloud agents:** `agy --remote-agent` is interactive only (no `--print`, `adapters/agy/FACTS.md`), so the Runner cannot start one. The Master starts each cloud agent with a Ticket the Chief writes; the agent pushes a branch; the Chief checks it locally like the Gate: the Project's `./verify --full` (or `npm test`), the diff against the allowed files, the acceptance criteria, one Claude review; the Master merges. Small read-only Home tickets may go to cloud slots; the Runner, delivery and security stay with Claude.
- **herald on cloud, 3 Tickets** (private, in `state/tickets/herald-agent/`), their Seams approved by the Master on one page: test hygiene (live DB, real agy, tracked files changed, clean-worktree failures, the two dependency lists); backend bugs (CORS crash, add lead 422, won and lost mixed up, the leads list); UI and docs (Settings page, report modal opener, naming, unused cockpit files, autopilot screenshot timing, `docs/project-specs.md`).
- **Parked:** the hardcoded name (with herald's authentication, before its release); herald's clinic data (the Master's own work once the Home is ready); the private-things repo (Day 6); the board's concurrency suggestion (Day 6 retro).
- **Board:** a narrow side panel (herdr spaces | Chief chat | board | file drawer), btop-clear; layout in ticket 05.
- **Checkpoints:** push after every two finished tickets. 9:30 PM: if herald's Tickets are not in PRs, herald step 3 waits for Day 6. 12:30 AM: no new starts; full suite, push `feat/day-5`, open its PR, write Day 6's starting list.

## Tickets

01 read a Request, close a Ticket · 02 the Gate re-runs `./setup` · 03 no report copies in the screenshot table · 04 a Blocked Ticket stays Blocked · 05 `guild board` · 06 `guild peek` · 07 `guild stats` · 08 test diet A: lint rules for the safe doors · 09 test diet B: remove the approved tests.

Blocking: 02, 03 and 04 after 01; 09 after 08 and the Master's approval of its list.

Lanes: Claude 1: 01, 02, 04. Claude 2: 08, 05, then 09. Cloud (3 slots): 06, 07, 03 first, then herald's three Tickets, then herald step 3 if there is time. Models: Sonnet for 01, 02, 04, 05, 08 (02 also gets a security review); Haiku for 09; cloud agents for 03, 06, 07. Builders share one checkout: each stages only its own files by name.

## Day 5 results (2026-11-27, evening)

- **Home: every ticket done** (01-08; 09 skipped by the Master, about 5 s gain). Reviewed (standards and spec; security for 02, twice) and fixed. Pushed with the full suite green; guildhall PR #3.
- **How the day really ran:**
  - Builders were Claude subagents spawned by the Chief, at most 2 at a time. Five at once, plus herald clones under `/tmp` (tmpfs, so RAM), filled the laptop's memory and killed herdr mid-day. Heavy work now lives on the big disk.
  - The shared git index swept one builder's staged files into another's commit. Builders now commit with explicit paths in one command.
- **Cloud agents (`agy --remote-agent`):** interactive only, so the Runner can't start them. The Chief drove them through herdr, after the Master gave the Antigravity for GitHub app access to the repo and attached it to the remote project (`adapters/agy/FACTS.md`). They run off-machine and survived the laptop crash.
- **Their work needed the Gate.** Each cloud branch got a local check (fresh clone, `./setup`, `./verify --full`) and a Claude review. Between them these caught:
  - a test fixture that only passed where agy is not installed
  - a write-on-read moved from the wrong endpoint
  - a list speed-up that would have blanked the UI
  - a lint that passed when its tool was missing
  - a "broken safety rule" that came from a test using a status the app never uses
- **herald outcome:**
  - PRs #17 (UI and docs) and #18 (safety Checks; its do-not-contact test is being corrected to real statuses before merge).
  - H-14 (test hygiene), H-15 (backend bugs, plus the Master's auto-close button) and H-18 (eslint) were finishing their last round at the close.
  - H-19 was dropped (false alarm).
