# 15: Lint runs inside the Box

**What to build:** a Project's own lint command never runs outside the Box. Today the per-edit lint Rail (after each file a Worker edits) and the Gate's lint step run the command named in the Project's `checks/lint.json` on the Master's machine, outside the Box, with settings read from the Worker's worktree. A Worker can change those from the shell (shell commands skip the file-write Rail), and linters load code from their config (eslint's config is JavaScript), so a Worker could run any command outside the Box (found by ticket 14's builder; rated High by its security review). Two changes:
- The lint command comes from the Ticket's base commit, read by the Runner the way ticket 07 reads the server list, and reaches the Rails through the Worker's environment. The worktree's `checks/lint.json` is never read for it.
- The lint command runs inside the Box, with the same binds and throwaway home as the Gate's other Project-code steps, in the per-edit Rail and at the Gate. Its findings still reach the Worker as today.

**Blocked by:** 14 (the Box's final shape)

**Status:** ready-for-agent

**Model hint:** sonnet, checked by the Chief, plus a security review

**Copy-from:** `guild/src/runner-servers.ts` (a Project file read at the base commit and passed through the environment), `guild/src/hook/lint.ts` and `guild/src/gate.ts` (`lintChanged`), `guild/src/sandbox.ts` (`boxedCommand`, `projectBinds`).

**Seam:** hook JSON into the PostToolUse Rail and `guild run` with the stub Adapter, against a fixture Project whose lint config is changed in the worktree to run a command that writes a marker outside the worktree, and whose lint at base is a fake linter that reports a finding. Catches: the worktree's lint config being used, the lint command running outside the Box, findings no longer reaching the Worker or the Gate. Misses: real eslint and ruff speed inside the Box (ticket 13).

- [ ] Changing `checks/lint.json` (or the linter's own config) in the worktree from the shell does not change the command the Rail or the Gate runs; the base commit's is used
- [ ] A lint command that tries to write outside the worktree fails inside the Box, at the Rail and at the Gate
- [ ] Lint findings still reach the Worker before its next model call, and still fail the Gate
- [ ] A Project with no lint config at base gets no lint, as today; a malformed one Blocks the Ticket before the Worker starts, naming the file
- [ ] `npm test` passes
