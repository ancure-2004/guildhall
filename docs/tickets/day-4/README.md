# Day 4: faster build loop, then the Reviewer and PRs

Source: `docs/specs/0001-guildhall-pilot.md` (build order Day 4) and the open items in `docs/tickets/day-3/README.md` ("Day 3 closed"). The speed-up grilling with the Master on 2026-11-26 settled ADR 0009 ("How we build the Home"). Read it before building.

## Decisions (grilling, 2026-11-26)

- **First:** two small tickets make the build loop faster before anything else: 01 (faster commit loop) and 02 (no stray test processes). Both use Haiku and are checked by the Chief, with both reviews.
- **How we build:** see ADR 0009. In short: docs-only commits skip the tests, other commits run the quick set, and the full suite runs once per finished ticket and before every push. Both reviews stay. `model: sonnet` is set in the ticket. Parallel builders run only on tickets with no shared files.
- **Then (grilling, 2026-11-26, second round):** the rest of Day 4 is the Reviewer and PR delivery, built one ticket at a time (heavy, Runner-touching):
  - **Reviewer:** once per Ticket, after the Gate, read-only, Hydrogen Medium (the Master's choice; Workers' model is revisited later). One pass with two verdicts, Spec and Standards (Matt Pocock's `code-review` method without sub-agents), against the Home's base standards (Matt's smells plus pstack's principles, about 30 lines, approved by the Master) and the Project's own. Must-fix: a fresh Builder with the must-fix list, the Gate again, one last review, else Blocked.
  - **PR:** opened by a script at zero tokens, not `no-mistakes` (it would review and test everything a second time). The body follows Matt's `pr` skill, shaped once into a fixed template: Summary (the Builder's smallest picture, checked by the Reviewer), Evidence (red-on-base before/after, screenshots, Verifier), Merge Danger (door from the Ticket, made only stricter by the Reviewer; blast radius and the one fact it is safe because of, from pstack's `blast-radius` idea), acceptance criteria, Reviewer suggestions, the local Evidence path. The privacy check runs over the diff and the body before any push.
  - **Images:** GitHub only attaches images through the browser, and a branch inside the Project makes every clone heavier, so screenshots go to a separate private Evidence repo, cleared 30 days after a PR lands. Before/after screenshots only for `visual: yes` Tickets.
  - **Ticket copies:** deleted when the PR opens (the branch is on GitHub); a Blocked Ticket keeps its copy. Changes the Master asks for on an open PR come as a follow-up Ticket that continues that branch.
  - **Ready and Landed:** Ready when the PR is open; `guild today` marks merged PRs Landed. Merging stays with the Master; small commits are kept.
  - **Setup and servers:** a Project's own `./setup` runs in each Ticket's copy (herald's leaves out the engines, about 1.2 GB per copy). Only the Verifier starts a Project's app: a Rail denies the Project's listed server commands, and the Runner stops what a Worker leaves running. Only one Verifier runs at a time, so two Workers never hold two sets of ports.
  - **Scale:** 2,500-3,000 PRs a month is the end goal, not today's: build for 2 Workers, measure everything (per-Attempt turns and time, Reviewer findings), plan the climb at the Day 6 retro. Two-way, small-blast-radius PRs are the later candidates for merging without the Master.
  - `show-me-your-work` (pstack's decision log) is not used for now; revisit at the retro.

## Tickets

01 faster commit loop · 02 no stray test processes · 03 a load-sensitive test · 04 FOUND once per Ticket · 05 tool calls per Attempt · 06 Project setup · 07 Workers never start servers · 08 base standards and the Reviewer Role (Chief writes, Master approves) · 09 the Reviewer step · 10 PR delivery · 11 Landed and follow-ups · 12 before and after screenshots · 13 proved end to end · 14 close the Box's escape routes (added after ticket 06's security review) · 15 lint runs inside the Box (found by ticket 14) · 16 one git copy per Ticket (ticket 14's second security review) · 17 Workers log in from a file (found by the real agy check) · 18 Reviewer fixes from the real run · H herald setup (herald repo, the Chief with the Master watching).

Blocking: 05 after 04; 07 after 06; 09 after 05 and 08; 10 after 09; 11 and 12 after 10; 13 after 07, 11, 12, 14, 15 and H; 14 after 06 and 07; 15 after 14; 16 after 14 and 15; 09 and 10 after 16 (the Master chose 16 first); 17 after 14, before 13; 18 after 09, before 10 and 13. Models: Haiku, except 09, 10, 14, 15 and 16 on Sonnet (10, 14, 15 and 16 also get a security review). One builder at a time (ADR 0009); 08 and H are the Chief's own work and may overlap. After 13: herald's five safety Checks and eslint as the first unattended Backlog Tickets, written with their Seams once 13 passes.

01 and 02 touch different files, so they may be built in parallel.

Frontier at the start: 01 and 02. Frontier now: 03, 04, 06, 08, H.

## Progress (2026-11-26)

01 and 02 done: built in parallel by Haiku builders, both reviews each, fixes from review, merged on `feat/day-4`. Measured on the Master's machine: a docs-only commit runs only the privacy check; a code commit runs the quick set in about 70 s (was 5-7 min); the full suite takes about 5.6 min (305 tests) and runs before each push. No test process is left after a full run. One known slow test (runner-parallel, "guild today shows which Ticket holds the Verifier") times out only when two suites run at once; it never failed alone.

03 added 2026-11-26 after the Day 4 retro with the Master (ADR 0009 updated the same day).

## Day 4 closed (2026-11-27)

Every ticket is done: 01-19 and H. Ticket 13 proved the whole path on herald with two real Tickets. H-13A2 (a Verifier-keeper journey) became PR #15, and H-13B (a Builder label fix, with before and after screenshots) became PR #16. The Master merged both, and `guild today` marked them Landed. The run found three Guild bugs, and all three were fixed the same day:
- NTFS file modes made every file look changed.
- Verifier-keepers re-ran the whole `./verify`.
- The PR Summary escaped code blocks.

It also found three smaller problems, each now a Request. The details are in ticket 13's Comments.

Also on this day:
- The full suite went from about 11.5 to 6 minutes, by running in 4 shards (ADR 0009, reopened).
- Home builder mode was added (ticket 19).
- The private-words list now exists.
- The PR Summary now opens with the Ticket's own "why and what".

Open for Day 5:
- **The test diet** (ADR 0009, "Next"): lint rules for the safe doors, then remove the tests those rules make redundant.
- **The Gate re-running `./setup`** before `./verify` (Request).
- **The three ticket-13 Requests.**
- **herald's first unattended Tickets:** its safety Checks and eslint, written with their Seams.
- **`guild board`, `guild peek` and `guild stats`.**
