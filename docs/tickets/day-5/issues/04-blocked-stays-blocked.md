# 04: A Blocked Ticket stays Blocked

**What to build:** a later `guild run` never re-marks an already-Blocked Ticket as "the Runner stopped while this Ticket was in flight". H-13A lost its real reason that way. When the Runner starts, it finds Tickets left in flight by a run that died and marks them; a Ticket that was already Blocked (or held, Ready, done) keeps its state and its first reason. Read the full Request with `guild request show` (ticket 01).

**Blocked by:** 01 (the full Request text)

**Status:** ready-for-agent

**Model hint:** sonnet, checked by the Chief

**Copy-from:** `guild/src/process-group.ts` and `guild/src/runner-state.ts` (where in-flight Tickets are found), `guild/test/runner-hard-stop.test.ts`.

**Seam:** `guild run` against a temp Home holding one Ticket Blocked with a reason, one left in flight by a killed run, and one held. Catches: the Blocked reason replaced, the in-flight one not marked, the held one changed. Misses: nothing beyond the Backlog states.

- [ ] A Blocked Ticket's state and reason survive any number of later `guild run`s
- [ ] A Ticket really left in flight is still marked, once, as today
- [ ] Held, Ready and done Tickets are untouched
- [ ] `npm test` passes
