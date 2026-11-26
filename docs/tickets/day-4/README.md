# Day 4: faster build loop, then the Reviewer and PRs

Source: `docs/specs/0001-guildhall-pilot.md` (build order Day 4) and the open items in `docs/tickets/day-3/README.md` ("Day 3 closed"). The speed-up grilling with the Master on 2026-11-26 settled ADR 0009 ("How we build the Home"). Read it before building.

## Decisions (grilling, 2026-11-26)

- **First:** two small tickets make the build loop faster before anything else: 01 (faster commit loop) and 02 (no stray test processes). Both use Haiku and are checked by the Chief, with both reviews.
- **How we build:** see ADR 0009. In short: docs-only commits skip the tests, other commits run the quick set, and the full suite runs once per finished ticket and before every push. Both reviews stay. `model: sonnet` is set in the ticket. Parallel builders run only on tickets with no shared files.
- **Then (tickets still to write):** FOUND filed once per Ticket, tool calls recorded per Attempt, herald's worktree setup, the Reviewer, PRs, and the first herald Tickets that run without the Master watching.

## Tickets

01 faster commit loop · 02 no stray test processes.

01 and 02 touch different files, so they may be built in parallel.

Frontier at the start: 01 and 02.
