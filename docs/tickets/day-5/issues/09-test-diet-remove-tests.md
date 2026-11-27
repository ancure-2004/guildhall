# 09: Test diet B: remove the approved tests

**What to build:** the suite gets faster with nothing lost. Remove or merge exactly the tests the Master approved in `docs/tickets/day-5/test-diet.md`, and note the full-suite time before and after.

**Blocked by:** 08, and the Master's approval of the list

**Status:** wontfix (the Master, Day 5: the gain is about 5 s; the list stays in test-diet.md for a quiet day)

**Model hint:** haiku, checked by the Chief

**Copy-from:** none: deletion and merging only, following the approved list.

**Seam:** the full suite and lint themselves. Catches: a removal outside the list, a rule that no longer covers what its test did. Misses: nothing beyond the list's own judgement (the Master's approval).

- [ ] Only tests on the approved list are removed or merged; the diff shows no other test change
- [ ] `npm run lint` and the full `npm test` pass; the before and after times are in the Comments
