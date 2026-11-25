# 05: No switching checks off

**What to build:** Gate step 1. Before any test runs, the Gate reads the lines the branch added since the base and refuses the Attempt if any adds a lint suppression (`noqa`, `type: ignore`, `eslint-disable`, `@ts-ignore`, `@ts-expect-error`) or a test skip (`pytest.skip`, `xfail`, `it.skip`, `test.skip`, `.only`), or if a lint config file changed (`ruff.toml`, eslint config, the `[tool.ruff]` part of `pyproject.toml`). A Check-maker Ticket is allowed all of these. The reason names file and line. Slips to Day 4 first if the day runs long.

**Blocked by:** 03

**Status:** proposed, waiting for the Master's approval

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/gate.ts` (`changedFiles`, the reason wording).

**Seam:** `guild run` with stub diffs that add each pattern. Catches: every pattern, the config files, the Check-maker exception, that `./verify` never ran. Misses: suppressions written in ways the list doesn't name.

- [ ] Each listed pattern on an added line fails the Attempt, naming file and line, and the Verifier is not run
- [ ] The same pattern on an unchanged or removed line passes
- [ ] A `[tool.ruff]` change in `pyproject.toml` fails; a dependency change in it passes
- [ ] A Check-maker Ticket with the same diffs passes this step
- [ ] `npm test` passes
