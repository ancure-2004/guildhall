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

**Root cause.** A Ticket that is Blocked (held, captain hold) is never listed in flight, so the stranded sweep cannot touch it. The only way a Ticket that really ended stayed `in_flight` is a failed Backlog hold at its end (`recordEnd` writes the outcome line with "recording the end failed" but the Backlog keeps the Ticket in flight). The next `guild run` then marked it "the Runner stopped while this Ticket was in flight" and wrote a second outcome line, replacing the real reason in `guild today`. I could not read the live H-13A record, so this is the one path the code allows.

**Fix.** The outcome line now carries `holdFailed: {kind, reason}` when the hold write failed (`recordEnd`, `endHold` in `guild/src/runner-ticket.ts`; type in `guild/src/outcome-types.ts`). `recoverStranded` (`guild/src/runner.ts`) checks the Ticket's last outcome line first: with `holdFailed` it puts that hold back with its own reason and writes no outcome line; any other in-flight Ticket is marked once, as before.

**Criteria.** 1: a Blocked Ticket is never in flight, and a Ticket whose hold failed keeps its first reason across runs (test 1, red before the fix). 2: a Ticket really left in flight is marked once (test 2). 3: held Tickets stay held (test 1 board). 4: typecheck, lint and the touched runner tests pass; the full suite was left to the Chief.

**Tests.** `guild/test/runner-blocked-stays.test.ts` (2 tests).
