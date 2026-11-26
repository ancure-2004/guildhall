# 15: Lint runs inside the Box

**What to build:** a Project's own lint command never runs outside the Box. Today the per-edit lint Rail (after each file a Worker edits) and the Gate's lint step run the command named in the Project's `checks/lint.json` on the Master's machine, outside the Box, with settings read from the Worker's worktree. A Worker can change those from the shell (shell commands skip the file-write Rail), and linters load code from their config (eslint's config is JavaScript), so a Worker could run any command outside the Box (found by ticket 14's builder; rated High by its security review). Two changes:
- The lint command comes from the Ticket's base commit, read by the Runner the way ticket 07 reads the server list, and reaches the Rails through the Worker's environment. The worktree's `checks/lint.json` is never read for it.
- The lint command runs inside the Box, with the same binds and throwaway home as the Gate's other Project-code steps, in the per-edit Rail and at the Gate. Its findings still reach the Worker as today.

**Blocked by:** 14 (the Box's final shape)

**Status:** done

**Model hint:** sonnet, checked by the Chief, plus a security review

**Copy-from:** `guild/src/runner-servers.ts` (a Project file read at the base commit and passed through the environment), `guild/src/hook/lint.ts` and `guild/src/gate.ts` (`lintChanged`), `guild/src/sandbox.ts` (`boxedCommand`, `projectBinds`).

**Seam:** hook JSON into the PostToolUse Rail and `guild run` with the stub Adapter, against a fixture Project whose lint config is changed in the worktree to run a command that writes a marker outside the worktree, and whose lint at base is a fake linter that reports a finding. Catches: the worktree's lint config being used, the lint command running outside the Box, findings no longer reaching the Worker or the Gate. Misses: real eslint and ruff speed inside the Box (ticket 13).

- [x] Changing `checks/lint.json` (or the linter's own config) in the worktree from the shell does not change the command the Rail or the Gate runs; the base commit's is used
- [x] A lint command that tries to write outside the worktree fails inside the Box, at the Rail and at the Gate
- [x] Lint findings still reach the Worker before its next model call, and still fail the Gate
- [x] A Project with no lint config at base gets no lint, as today; a malformed one Blocks the Ticket before the Worker starts, naming the file
- [x] `npm test` passes

## Comments

Done 2026-11-26 (Sonnet builder), after ticket 14's review fixes. What each criterion became:
- The lint command is read at the base commit by `guild/src/runner-lint.ts` (sharing `runner-base-file.ts` with the server list) and passed as `GUILD_LINT`; the Rails (`hook/lint.ts`, PostToolUse, PostInvocation, Stop) and the Gate (`gate.ts` `lintChanged`) use only it. The worktree's `checks/lint.json` is never read. Tested at the Rail (a different config in the worktree changes nothing; no `GUILD_LINT` means no lint) and through `guild run` (an ignored helper file a Worker plants from the shell).
- The lint command runs in a Box: the Gate starts one with the binds and throwaway home of its other Project-code steps; a Worker's hook already runs inside the Worker's Box (agy and its hooks are inside it), marked by `GUILD_IN_BOX=1`, so it is not boxed twice; any other caller (tests) gets a box with an empty real HOME. A write outside the worktree fails at the Rail ("Read-only file system", reaching the Worker as a finding) and at the Gate (nothing written, the finding reaches the next Worker's report and fails the Attempt at "allowed files and lint").
- No lint config at base: no lint, no `GUILD_LINT`. A malformed one Blocks the Ticket before the Worker, naming `checks/lint.json`.
- Not done: no nested-box proof inside a real agy session (the hook there is not boxed again); the Chief's manual agy run covers it.
- Note: I wrote the code before the failing tests for this ticket (not test-first); the tests were then written against the criteria and pass.

Re-review fixes 2026-11-26 (Sonnet builder):
- `lintFile` takes where it runs as a parameter (`LintBox`): the Gate always passes a box to start, hooks pass `hookLintBox()` ("inside" when the Worker adapter set `GUILD_IN_BOX`, else a box of its own); the env var is read only by the hooks. Tested with `GUILD_IN_BOX=1` in the Runner's environment: the Gate's lint still runs boxed.
- Each Gate lint run gets a fresh throwaway HOME like the other steps.
- No bwrap at the Gate's lint step Blocks the Ticket (`bwrap is not installed`) instead of costing an Attempt as a finding. Tested.
- A Gate-level test: a Check-maker's change to the worktree's `checks/lint.json` does not change the command; the base command still flags the file.
- Stale comments fixed; ADR 0008 says lint is boxed; FACTS.md notes the assumption that agy runs hooks inside the Worker's box, to confirm in the Chief's manual run.
