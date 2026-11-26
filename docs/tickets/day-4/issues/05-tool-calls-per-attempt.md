# 05: Tool calls per Attempt

**What to build:** the outcome log records each Attempt, not only the Ticket total: for every Attempt its number, its tool calls (turns), how it ended (Gate step that failed, Verifier exit, hard stop, held) and how long it took. The retro and the climb toward high throughput (ADR 0009, the Day 4 grilling) need to see where turns and minutes go. The Ticket-level totals stay, so existing readers of the outcome log keep working.

**Blocked by:** 04

**Status:** ready-for-agent

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/runner-ticket.ts` (the `Finish` record and how the outcome line is written), `guild/src/runner-state.ts` (the outcome log), `guild/test/runner-turn-budget.test.ts` (turns in the outcome).

**Seam:** `guild run` with the stub Adapter over Tickets that take one, two and three Attempts, then reading `outcomes.jsonl`. Catches: a missing Attempt, turns summed into the wrong Attempt, a missing end reason or duration, a changed Ticket-level field. Misses: real agy's turn counting (proved on Day 3).

- [ ] Each outcome line has one entry per Attempt started, in order, with turns, how it ended and seconds taken
- [ ] The Attempts' turns add up to the Ticket's existing `turns` total
- [ ] A hard-stopped Attempt is recorded as ended by the hard stop
- [ ] Every field the outcome line had before keeps its name and meaning
- [ ] `npm test` passes
