# 12: Before and after screenshots

**What to build:** for a Ticket whose header says `visual: yes`, the PR shows the touched journeys before and after. The Gate runs the Verifier's journeys for the touched features on the base commit too (in the red-on-base checkout, through the Verifier queue), keeps those screenshots as "before", and the PR's Evidence section shows each journey's before and after side by side. A Ticket with `visual: no` costs nothing extra. If the "before" run cannot produce a screenshot (the journey is new), the PR says "new" in its place rather than failing.

**Blocked by:** 10

**Status:** in-progress (part A built: the Gate's before run; part B, the PR body, after ticket 11)

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/gate-seams.ts` (the red-on-base checkout), `guild/src/runner-gate.ts` (the Verifier queue), ticket 10's PR body code.

**Seam:** `guild run` with a fixture Project whose fake Verifier writes a named screenshot file for each run, and the stub `gh`. Catches: a base run for a `visual: no` Ticket, a missing before or after, a before run outside the Verifier queue, a new journey failing the Ticket. Misses: whether real screenshots are useful (the Master, ticket 13).

- [ ] A `visual: yes` Ticket's PR body pairs each touched journey's before and after screenshot
- [x] A `visual: no` Ticket runs no base Verifier
- [x] The base run goes through the Verifier queue
- [x] A journey with no base screenshot shows "new" and the Ticket still passes
- [ ] `npm test` passes

**Comments:** Part A (the Gate's before run, `guild/src/gate-before.ts`, `before.json` in the attempt's Evidence folder) is built. The "new" criterion is ticked only as far as before.json records "new"; the PR-body side (pairing the screenshots in the PR, and the "new" line) is part B, after ticket 11. The Verifier contract for `VERIFY_JOURNEYS` is in `guild/README.md`; herald's Verifier does not honour it yet. Delivery's screenshot listing walks the whole attempt folder, so part B must skip `before/`.
