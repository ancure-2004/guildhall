# Day 6: starting list

Source: the close of Day 5, 2026-11-27. **This is a starting list, not the plan:** the Master grills it at the start of the Day 6 session, and the tickets come from that grilling.

## Carried over
- **herald branches not yet PR'd at the Day 5 close.** For each one, one local check and one review, then a PR or a new Ticket:
  - H-14, test hygiene: tests stay correct whether or not agy is installed, and Python packages are pinned
  - H-15, backend bugs: CORS, add-lead 422, won and lost, the leads list, read-never-writes, and the auto-close button
  - H-18, frontend eslint and `checks/lint`
- **Merge order:** #18 before anything else that touches `checks/`; H-14 before branches that remove lines from `known-failures.txt`.
- **Open Requests:** `guild today` for the live list. Earlier days' herald Requests close as their PRs land.

## From the spec's build order
- **The first retro**, which reads the outcome log (`guild stats`), not transcripts. It also tunes the budgets, decides the board's concurrency suggestion (story 69) and the test diet's merges, and looks at the cost of the Gate re-running setup (about 2 minutes per herald Attempt, with no cache).
- **The private-things repo**, which the Master moved to Day 6.

## Learned on Day 5 (apply from the start)
- **Cloud agents:** their branches go through the same Gate: a local fresh-clone check and a review. A cloud machine can differ from the laptop (Python and package versions, agy installed or not), so pin versions.
- **Local limits:** at most 2 Claude subagents at once, and no heavy work under `/tmp`.
