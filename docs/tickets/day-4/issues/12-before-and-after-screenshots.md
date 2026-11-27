# 12: Before and after screenshots

**What to build:** for a Ticket whose header says `visual: yes`, the PR shows the touched journeys before and after. The Gate runs the Verifier's journeys for the touched features on the base commit too (in the red-on-base checkout, through the Verifier queue), keeps those screenshots as "before", and the PR's Evidence section shows each journey's before and after side by side. A Ticket with `visual: no` costs nothing extra. If the "before" run cannot produce a screenshot (the journey is new), the PR says "new" in its place rather than failing.

**Blocked by:** 10

**Status:** ready-for-human (built, reviewed; `npm test` runs with the next push)

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/gate-seams.ts` (the red-on-base checkout), `guild/src/runner-gate.ts` (the Verifier queue), ticket 10's PR body code.

**Seam:** `guild run` with a fixture Project whose fake Verifier writes a named screenshot file for each run, and the stub `gh`. Catches: a base run for a `visual: no` Ticket, a missing before or after, a before run outside the Verifier queue, a new journey failing the Ticket. Misses: whether real screenshots are useful (the Master, ticket 13).

- [x] A `visual: yes` Ticket's PR body pairs each touched journey's before and after screenshot
- [x] A `visual: no` Ticket runs no base Verifier
- [x] The base run goes through the Verifier queue
- [x] A journey with no base screenshot shows "new" and the Ticket still passes
- [ ] `npm test` passes

**Comments:** Part A (the Gate's before run, `guild/src/gate-before.ts`, `before.json` in the attempt's Evidence folder) is built. The "new" criterion is ticked only as far as before.json records "new"; the PR-body side (pairing the screenshots in the PR, and the "new" line) is part B, after ticket 11. The Verifier contract for `VERIFY_JOURNEYS` is in `guild/README.md`; herald's Verifier does not honour it yet. Delivery's screenshot listing walks the whole attempt folder, so part B must skip `before/`.

Part B (`guild/src/delivery-pairs.ts`, `delivery-body.ts`, `delivery.ts`): the PR body's Evidence section is a Journey | Before | After table read from before.json, "new" where the base made none; a base run that failed or did not run shows every journey as "new" with one line naming the reason. The base screenshots are uploaded once each to `<project>/<ticket>/attempt-<n>/before/`, recorded in delivered.json before each upload. A Ticket without before.json (or `visual: no`) keeps the old wording. Tests: `guild/test/runner-delivery-pairs.test.ts`; the upload assertion in `runner-delivery-screenshots.test.ts` now counts the base run's uploads too. `npm test` is not ticked: the full suite has not been run by the builder.

Fix batch (after the Chief's review): leftover before.json, before/ and checkout are removed before the base run (a link unlinked, never followed); a removal that fails is one line, and the base run still never fails the Ticket; before.json must be a regular file; two screenshots that map to one Evidence path Block before any upload; the screenshot walker moved to `guild/src/screenshots.ts` (one BEFORE_FOLDER, one journeyOf); `removeBaseFolder` is now `removeRunnerPath`. Tests: `runner-delivery-pairs.test.ts` (planted before.json/before/, name clash).
