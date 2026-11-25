# 05: No switching checks off

**What to build:** Gate step 1. Before any test runs, the Gate reads the lines the branch added since the base and refuses the Attempt if any adds a lint suppression (`noqa`, `type: ignore`, `eslint-disable`, `@ts-ignore`, `@ts-expect-error`) or a test skip (`pytest.skip`, `xfail`, `it.skip`, `test.skip`, `.only`), or if a lint config file changed (`ruff.toml`, eslint config, the `[tool.ruff]` part of `pyproject.toml`). A Check-maker Ticket is allowed all of these. The reason names file and line. Slips to Day 4 first if the day runs long.

**Blocked by:** 03

**Status:** done

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/gate.ts` (`changedFiles`, the reason wording).

**Seam:** `guild run` with stub diffs that add each pattern. Catches: every pattern, the config files, the Check-maker exception, that `./verify` never ran. Misses: suppressions written in ways the list doesn't name.

- [x] Each listed pattern on an added line fails the Attempt, naming file and line, and the Verifier is not run
- [x] The same pattern on an unchanged or removed line passes
- [x] A `[tool.ruff]` change in `pyproject.toml` fails; a dependency change in it passes
- [x] A Check-maker Ticket with the same diffs passes this step
- [x] `npm test` passes

## Comments

**Done 2026-11-26** (Haiku subagent in its own worktree, built in parallel with ticket 06, merged by the Chief; Matt's two-axis review over both). `guild/src/gate-switched-off.ts`; a finding fails the Attempt at step "no switching checks off" and `./verify` does not run. The ruff and eslint config file names are already denied to Builders by their allowed files, so the scope step catches those first; this check is the second layer (and covers Verifier-keepers and the `[tool.ruff]` part of `pyproject.toml`).

Review fixes: only code files are read (a doc or Ticket mentioning `noqa` is fine), patterns match whole words (`unit.skip` passes, `it.only.each` is refused), and ruff settings written as dotted keys in `pyproject.toml` count as lint config.
