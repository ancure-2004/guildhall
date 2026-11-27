# 07: `guild stats`

**What to build:** the Master sees whether the environment is getting cheaper and more trustworthy (spec story 71). `guild stats` reads `state/outcomes.jsonl` and prints, for the last 7 days (`--since <days>`, or `--all`): Tickets Landed, average turns and Attempts per Landed Ticket, Blocked rate, Reviewer must-fix count, and the revert rate as "not recorded yet" (reverts are not in the log). Grouped by Project, with a total line. Zero tokens, read-only.

**Blocked by:** None (can start immediately)

**Status:** done

**Model hint:** cloud agent; the Chief checks it locally: `npm test`, the diff, the criteria, one Claude review

**Copy-from:** `guild/src/outcomes-read.ts`, `guild/src/outcome-types.ts`, `guild/src/commands/today.ts`.

**Seam:** `guild stats` against a temp Home with a hand-written `outcomes.jsonl` (Landed, Blocked, held, two Projects, lines older than 7 days, one malformed line). Catches: wrong averages or rates, old lines counted in the default period, a malformed line crashing it. Misses: nothing.

- [x] Default period is 7 days; `--since 30` and `--all` change it; numbers match the fixture's hand-worked values
- [x] Revert rate prints "not recorded yet", never 0%
- [x] A malformed line is skipped and counted in one note line; an empty or missing log prints "no outcomes yet"
- [x] `npm test` passes

## Comments

- Default period, `--since <days>`, `--all`: `parseArgs` and `inPeriod` in `guild/src/stats.ts`. Test: `guild/test/stats.test.ts` ("default period ... hand-worked numbers" and "--since 30 and --all"), numbers worked by hand in the fixture's doc comment.
- Revert rate: a fixed "Revert rate: not recorded yet (reverts are not in the log)" line, never a percentage. Test: "the revert rate says not recorded yet".
- Malformed lines: `readOutcomeLog` in `guild/src/outcomes-read.ts` now counts the non-blank lines it skips; `readOutcomes` keeps its behaviour on top of it. `statsReport` prints one note line for them, and an empty or missing log prints "no outcomes yet". Test: the malformed-line and missing-log tests.
- Measures: Landed counts each Ticket's Landed line once; its turns and attempts come from its last Ready line (`lastReady`). Blocked rate = Blocked over Ready plus Blocked lines in the period. Must-fix sums `reviewMustFix` over those end lines.
- Command: `guild/src/commands/stats.ts` re-exports `statsCommand` from `guild/src/stats.ts`; `guild/test/cli.test.ts` help list updated. Bad arguments exit 1 with the usage line (test: "a bad period is refused").
- `AGENTS.md` still lists `guild stats` under "Not built yet"; left for the Chief to move with the board's line.

### Review fixes

1. Tickets, not end lines: `summarise` collapses each Ticket (keyed by Project and id) to its latest end line in the period (ready, blocked or held, by `at`). Blocked rate = Tickets whose latest end is blocked over Tickets whose latest end is ready or blocked; a Ticket whose latest end is held is left out of the rates. Must-fix comes from that same latest line. Test: the default-period and `--since 30`/`--all` numbers (herald's H-13A has two blocked lines, counted once), and "a Ticket counts once, by its latest end" (blocked then Ready; blocked twice).
2. `--since` counts each line by its own `at`: `inPeriod` filters lines by their own time before the collapse. Test: "a line counts by its own time" (a Blocked line 10 days old is out of 7 days and in 30); the help line says "each line counts by its own time" (test: "the help line says ...").
3. Smells: the total is `summarise` over every period line (no field-by-field sums; `total()` removed); `ended` is now `withEnd`, the Tickets with an end; one `STATE` map and the `END_STATES` set are the only place the state strings live; rows are `{name, s}` records.
4. README: a paragraph on `guild stats` in `guild/README.md` (the `--since` rule and the collapse).
