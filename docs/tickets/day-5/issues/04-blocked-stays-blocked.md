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

**Tests.** `guild/test/runner-blocked-stays.test.ts` (4 tests, see Review fixes).

### Review fixes

- One mechanism: `holdFailed` is gone. `started.json` holds the Ticket's outcome-line count at its start (no clock times); a Ticket in flight whose log has more lines was ended, and its hold is restored from its last line (a failed-hold note cut off), with no new outcome. An old failed-hold end cannot mask a later stranded run (test 2).
- Types: `endedHold` returns `endHold`'s typed result; the state is checked against the three values, the reason with `typeof`; `EndLike` is shared by `Finish` and outcome lines.
- The log is read once per sweep. `started.json` stays after a normal end (a failed hold write still needs it); each start replaces it.
- Docs: `guild/README.md` (the Runner paragraph) says the sweep restores holds from the log. ADR 0003 left alone (settled).
- Hard-kill test (test 3): a stand-in for the Backlog tool makes the hold a no-op and the notifier SIGKILLs the Runner right after the end is recorded; two later runs keep the first reason. Red without the guard. Test 4: really in-flight marked once; held, Blocked, Ready untouched.
