# 12: Before and after screenshots

**What to build:** for a Ticket whose header says `visual: yes`, the PR shows the touched journeys before and after. The Gate runs the Verifier's journeys for the touched features on the base commit too (in the red-on-base checkout, through the Verifier queue), keeps those screenshots as "before", and the PR's Evidence section shows each journey's before and after side by side. A Ticket with `visual: no` costs nothing extra. If the "before" run cannot produce a screenshot (the journey is new), the PR says "new" in its place rather than failing.

**Blocked by:** 10

**Status:** ready-for-agent

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/gate-seams.ts` (the red-on-base checkout), `guild/src/runner-gate.ts` (the Verifier queue), ticket 10's PR body code.

**Seam:** `guild run` with a fixture Project whose fake Verifier writes a named screenshot file for each run, and the stub `gh`. Catches: a base run for a `visual: no` Ticket, a missing before or after, a before run outside the Verifier queue, a new journey failing the Ticket. Misses: whether real screenshots are useful (the Master, ticket 13).

- [ ] A `visual: yes` Ticket's PR body pairs each touched journey's before and after screenshot
- [ ] A `visual: no` Ticket runs no base Verifier
- [ ] The base run goes through the Verifier queue
- [ ] A journey with no base screenshot shows "new" and the Ticket still passes
- [ ] `npm test` passes
