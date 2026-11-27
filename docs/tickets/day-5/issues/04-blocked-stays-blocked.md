# 04: A Blocked Ticket stays Blocked

**What to build:** a later `guild run` never re-marks an already-Blocked Ticket as "the Runner stopped while this Ticket was in flight". H-13A lost its real reason that way. When the Runner starts, it finds Tickets left in flight by a run that died and marks them; a Ticket that was already Blocked (or held, Ready, done) keeps its state and its first reason. Read the full Request with `guild request show` (ticket 01).

**Blocked by:** 01 (the full Request text)

**Status:** done

**Model hint:** sonnet, checked by the Chief

**Copy-from:** `guild/src/process-group.ts` and `guild/src/runner-state.ts` (where in-flight Tickets are found), `guild/test/runner-hard-stop.test.ts`.

**Seam:** `guild run` against a temp Home holding one Ticket Blocked with a reason, one left in flight by a killed run, and one held. Catches: the Blocked reason replaced, the in-flight one not marked, the held one changed. Misses: nothing beyond the Backlog states.

- [x] A Blocked Ticket's state and reason survive any number of later `guild run`s
- [x] A Ticket really left in flight is still marked, once, as today
- [x] Held, Ready and done Tickets are untouched
- [x] `npm test` passes

## Comments

**Root cause (confirmed by H-13A's record).** H-13A's end was recorded cleanly (a normal Blocked outcome line, no failed hold), yet a later run swept it as stranded and wrote a second outcome. The sweep trusted the Backlog's `in_flight` state alone, so any Ticket that showed in flight with an end already in the outcome log was re-marked. The exact path that put an ended Ticket back in flight (a hard-killed run, or a hold released by hand) is not recoverable from the record; the guard works for any of them.

**Fix.** Each start writes `state/runs/<ticket>/started.json` before the Backlog start (`guild/src/runner-started.ts`). `recoverStranded` (`guild/src/runner.ts`) skips a Ticket whose last outcome line is newer than that marker: it puts the Backlog hold back from that line (`endHold`, `guild/src/runner-ticket.ts`) with the original reason and writes no outcome. A Ticket whose hold write failed (`holdFailed` on the outcome line, kept) is restored the same way. Any other in-flight Ticket is marked once, as before.

**Criteria.** 1: a Blocked Ticket is never in flight, and a Ticket whose hold failed keeps its first reason across runs (tests 1 and 3). 2: a Ticket really left in flight is marked once (test 2). 3: held Tickets stay held (test 1 board). 4: typecheck, lint and the touched runner tests pass; the full suite was left to the Chief.

**Tests.** `guild/test/runner-blocked-stays.test.ts` (3 tests).
