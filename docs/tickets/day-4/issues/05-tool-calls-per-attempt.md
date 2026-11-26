# 05: Tool calls per Attempt

**What to build:** the outcome log records each Attempt, not only the Ticket total: for every Attempt its number, its tool calls (turns), how it ended (Gate step that failed, Verifier exit, hard stop, held) and how long it took. The retro and the climb toward high throughput (ADR 0009, the Day 4 grilling) need to see where turns and minutes go. The Ticket-level totals stay, so existing readers of the outcome log keep working.

**Blocked by:** 04

**Status:** done

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/runner-ticket.ts` (the `Finish` record and how the outcome line is written), `guild/src/runner-state.ts` (the outcome log), `guild/test/runner-turn-budget.test.ts` (turns in the outcome).

**Seam:** `guild run` with the stub Adapter over Tickets that take one, two and three Attempts, then reading `outcomes.jsonl`. Catches: a missing Attempt, turns summed into the wrong Attempt, a missing end reason or duration, a changed Ticket-level field. Misses: real agy's turn counting (proved on Day 3).

- [x] Each outcome line has one entry per Attempt started, in order, with turns, how it ended and seconds taken
- [x] The Attempts' turns add up to the Ticket's existing `turns` total
- [x] A hard-stopped Attempt is recorded as ended by the hard stop
- [x] Every field the outcome line had before keeps its name and meaning
- [x] `npm test` passes

## Comments

Done 2026-11-26 (Haiku builder). Each outcome line has `perAttempt`: one entry per Attempt started, in order, with `attempt` (number), `turns` (tool calls, denied ones too), `end` (the failed Gate step, `Verifier exit <n>`, `held`, `hard stop`, `alarm`, `interrupted`, `adapter could not start`, `gate blocked`) and `seconds`. The entries' turns sum to the Ticket's `turns`; the Ticket-level fields keep their names. The Attempt's turns are now counted before the alarm and interrupt checks, so an interrupted Attempt's calls count toward `turns` too (an interrupted run writes no outcome line). Tests: new `guild/test/runner-per-attempt.test.ts` (5). Full `npm test`: 313 pass, 0 fail, 367 s (typecheck and lint clean).
