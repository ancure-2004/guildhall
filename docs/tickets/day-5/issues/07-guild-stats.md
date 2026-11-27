# 07: `guild stats`

**What to build:** the Master sees whether the environment is getting cheaper and more trustworthy (spec story 71). `guild stats` reads `state/outcomes.jsonl` and prints, for the last 7 days (`--since <days>`, or `--all`): Tickets Landed, average turns and Attempts per Landed Ticket, Blocked rate, Reviewer must-fix count, and the revert rate as "not recorded yet" (reverts are not in the log). Grouped by Project, with a total line. Zero tokens, read-only.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

**Model hint:** cloud agent; the Chief checks it locally: `npm test`, the diff, the criteria, one Claude review

**Copy-from:** `guild/src/outcomes-read.ts`, `guild/src/outcome-types.ts`, `guild/src/commands/today.ts`.

**Seam:** `guild stats` against a temp Home with a hand-written `outcomes.jsonl` (Landed, Blocked, held, two Projects, lines older than 7 days, one malformed line). Catches: wrong averages or rates, old lines counted in the default period, a malformed line crashing it. Misses: nothing.

- [ ] Default period is 7 days; `--since 30` and `--all` change it; numbers match the fixture's hand-worked values
- [ ] Revert rate prints "not recorded yet", never 0%
- [ ] A malformed line is skipped and counted in one note line; an empty or missing log prints "no outcomes yet"
- [ ] `npm test` passes
