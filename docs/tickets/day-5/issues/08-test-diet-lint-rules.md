# 08: Test diet A: lint rules for the safe doors

**What to build:** the safe doors are enforced by lint instead of by tests (ADR 0009 "Next"). Three rules, each with a bad example it flags and a good example it allows (spec story 63, `checks/rules-have-examples.test.ts`):
- git runs only through `git-safe.ts`;
- child processes start only through the exec and Box modules;
- `gh` is called only from the delivery modules.
Existing violations, if any, go on an allowed list that can only shrink (story 64). The ticket also writes `docs/tickets/day-5/test-diet.md`: each test these rules make redundant, with the rule that now covers it, and tests that repeat one scenario and could merge. It deletes no test: the Master approves the list first (ticket 09).

**Blocked by:** None (can start immediately)

**Status:** done

**Model hint:** sonnet, checked by the Chief (it edits `eslint.config.js` and `checks/`, which Workers may never touch: Claude-built only)

**Copy-from:** `checks/one-writer-rule.test.ts` (a door rule with bad and good examples), `eslint.config.js`.

**Seam:** each rule's test lints a bad and a good example file. Catches: a rule that flags nothing or flags the door itself. Misses: a door reached a way the rule does not see (dynamic imports are covered as in the one-writer rule).

- [x] Three rules, each with a bad and a good example, and `rules-have-examples` passes
- [x] `npm run lint` passes on the Home (with the allowed list if needed)
- [x] `docs/tickets/day-5/test-diet.md` lists each test to remove or merge, with the covering rule or the test it merges into
- [x] No test is deleted; `npm test` passes

## Comments

- Criterion 1 (three rules with bad and good examples): `guild/git-door`, `guild/process-door`, `guild/gh-door` in `eslint-doors.js` (plugin `guild` in `eslint.config.js`); examples in `checks/door-rules.test.ts`; `rules-have-examples` passes unchanged because it reads the real resolved config. Dynamic imports and `require` are covered for node:child_process; git and gh are matched as the first argument (or first argv item) of spawn, exec, boxedCommand and the like, as `git`, a path ending in it, or a shell string starting with it. Misses: a program name held in a variable or built at runtime.
- Doors: git is `guild/src/git-safe.ts`; processes are `runner-steps.ts` (exec), `git-safe.ts`, `sandbox.ts` and `process-group.ts`; gh is `guild/src/delivery*.ts`. Type-only imports are fine anywhere.
- Criterion 2 (lint passes): allowed lists, which `checks/door-rules.test.ts` holds shrink-only (each listed file must still break its rule; each list has a cap). Git: `delivery-git.ts` (boxed `git bundle`), `commands/privacy-check.ts`. gh: `landed.ts`, `landed-evidence.ts`. Processes: 11 files (`backlog`, `copies`, `copy-changes`, `delivery-git`, `landed-evidence`, `landed`, `notify`, `neutral-repo`, `commands/privacy-check`, `hook/lint`, `adapters/agy/worker`).
- Criterion 3: `docs/tickets/day-5/test-diet.md`. Honest result: the rules make one assertion redundant (the gh-callers scan in a delivery test) and 11 tests could merge into 5, about 18 s of test time. The hostile-.git tests prove hardening inside git-safe and the Box, which lint cannot see, so they stay.
- Criterion 4: no test deleted.
- Note: my first files were committed inside another builder's commit (`feat(guild): request show and ticket close`) because the checkout's index is shared.

### Review fixes

- One record per door in `eslint-doors.js` (`DOORS`: id, doors, allowed, cap, message built from the record), read by `eslint.config.js` and the test.
- Calls are followed through `import { spawnSync as run }`, `const run = spawnSync`, namespace members and `{ file: "git" }` command objects; `/re/.exec(...)` and other `.exec` calls are not flagged. Re-exports, `export *`, `process.getBuiltinModule` and `createRequire(...)(...)` are flagged.
- Shrink-only is real: the test runs the actual rule on every allowed file (it must still report), `cap` must equal the list length, and each door file must itself report (a door that does not do the thing is refused). `sandbox.ts` and `process-group.ts` left the process doors (no child_process value import).
- test-diet.md count corrected: 8 tests into 4, plus the optional row.
- Known limits (the Box covers them): a program name in a variable or built at runtime; `sh -c`, `env` or other wrappers, and packages other than child_process; an alias made after its first use or by destructuring.
