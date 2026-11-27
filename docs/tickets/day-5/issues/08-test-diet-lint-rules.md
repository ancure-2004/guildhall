# 08: Test diet A: lint rules for the safe doors

**What to build:** the safe doors are enforced by lint instead of by tests (ADR 0009 "Next"). Three rules, each with a bad example it flags and a good example it allows (spec story 63, `checks/rules-have-examples.test.ts`):
- git runs only through `git-safe.ts`;
- child processes start only through the exec and Box modules;
- `gh` is called only from the delivery modules.
Existing violations, if any, go on an allowed list that can only shrink (story 64). The ticket also writes `docs/tickets/day-5/test-diet.md`: each test these rules make redundant, with the rule that now covers it, and tests that repeat one scenario and could merge. It deletes no test: the Master approves the list first (ticket 09).

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

**Model hint:** sonnet, checked by the Chief (it edits `eslint.config.js` and `checks/`, which Workers may never touch: Claude-built only)

**Copy-from:** `checks/one-writer-rule.test.ts` (a door rule with bad and good examples), `eslint.config.js`.

**Seam:** each rule's test lints a bad and a good example file. Catches: a rule that flags nothing or flags the door itself. Misses: a door reached a way the rule does not see (dynamic imports are covered as in the one-writer rule).

- [ ] Three rules, each with a bad and a good example, and `rules-have-examples` passes
- [ ] `npm run lint` passes on the Home (with the allowed list if needed)
- [ ] `docs/tickets/day-5/test-diet.md` lists each test to remove or merge, with the covering rule or the test it merges into
- [ ] No test is deleted; `npm test` passes
