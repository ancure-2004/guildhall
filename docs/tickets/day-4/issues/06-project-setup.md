# 06: Project setup

**What to build:** a new worktree is ready to work in. When a Project has its own `./setup` script at its root (beside `./verify`), the Runner runs it in every new worktree before the Worker starts, and in the red-on-base checkout before the Seam tests run there. The private per-Project setup command the Runner already supports stays as the fallback for a Project without `./setup`. A setup that fails or runs past the Gate timeout Blocks the Ticket with the setup's own last lines as the reason (an environment problem, not the Worker's fault, so no further Attempt). Setup runs inside the Box like the Gate's other Project-code steps.

**Blocked by:** None (can start immediately)

**Status:** done

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/runner-steps.ts` (`projectSetup`, `runSetup`), `guild/src/gate-seams.ts` (setup in the red-on-base checkout), `guild/test/runner-queue.test.ts` ("a failing Project setup command blocks the Ticket").

**Seam:** `guild run` against a fixture Project whose `./setup` writes a marker file, fails, or hangs. Catches: setup not run before the Worker, not run in the red-on-base checkout, run outside the Box, a failure or hang not Blocking with its reason, the fallback ignored. Misses: herald's real setup time and size (proved in ticket 13).

- [x] A Project with `./setup` gets it run once in each new worktree, before the Worker starts
- [x] The red-on-base checkout also runs `./setup` (the base commit's own, when it has one; else the fallback)
- [x] A Project without `./setup` uses the private setup command as today, and with neither, nothing runs
- [x] A failing or hung `./setup` Blocks the Ticket with its last output lines, no further Attempt
- [x] `./setup` runs inside the Box: it cannot write outside the worktree
- [x] `npm test` passes

## Comments

Done 2026-11-26 (Haiku builder): the Project's own `./setup` runs boxed (bwrap, worktree as the only writable path, Gate step timeout) in each new worktree before the Worker and in the red-on-base checkout before the Seam tests; the private setup command stays the unboxed fallback. A failing, hung or symlinked `./setup` Blocks the Ticket (`project setup failed: ./setup <exit|signal|timed out after N>: <last lines>`), no Worker and no further Attempt. 9 new tests in `guild/test/runner-project-setup.test.ts`. Full `npm test`: 322 pass, 0 fail, 376 s.

Review fixes 2026-11-26: ./setup now gets the Gate's binds (projectBinds: git works, hooks and config stay read-only) in the worktree and the base checkout; its process group is stopped when setup exits, so background leftovers end; red-on-base tests added for the fallback and for a failing or hung setup in the base checkout; reasonTail is one helper; stale setup comments fixed. Full `npm test` after the fixes: 327 pass, 0 fail, 421 s.
