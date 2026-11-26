# 16: One git copy per Ticket

**What to build:** each Ticket works in its own full git copy of the Project (a clone), not a worktree of the shared repo. With a worktree, every Box shares one git folder with the Master's copy and the other Tickets, so a Worker can move `main`, move another Ticket's branch, or plant objects that fool the Gate's view of what changed (ticket 14's second security review, 2026-11-26). With its own copy, a Box can only write that copy; the Master's copy is never bound into any Box. The Master approved the design on 2026-11-26.

For each Ticket the Runner:
1. **Updates the Master's copy from GitHub** (fetch only; when the Project has an `origin` remote) and takes the base from `origin/main`, else the local `main`.
2. **Makes the Ticket's copy** at the same place worktrees live today (`projects/<project>--<ticket>`): a clone of the Master's copy that shares no files with it (no hard links, no alternates; herald's git folder is about 20 MB), with branch `guild/<ticket>` at the base. Setup runs there as today.
3. **Boxes only that copy.** The binds for the Project's shared git folder, its read-only guards and the per-worktree entries (tickets 11 and 14 on Day 3/4) are removed where the copy makes them unneeded.
4. **Decides what changed without trusting the copy's git:** the base's file list and blob ids come from the Master's copy (`git ls-tree` there, through git-safe); each file in the Ticket's copy is hashed by content with `git hash-object --no-filters`, run where the copy's own config is never read. Changed, added and deleted files come from comparing the two. The scope check, the switched-off check, red-on-base and lint use that list. No trust decision runs git with the copy's own config.
5. **Red-on-base** checks out the base from the Master's copy (as today), not from the Ticket's copy.

Pushing the branch is ticket 10's: it must push without trusting the copy's config (the URL and settings given on the command line), which ticket 10's text will say. A held or Blocked Ticket keeps its copy, as worktrees are kept today.

**Blocked by:** 14, 15

**Status:** ready-for-agent

**Model hint:** sonnet, checked by the Chief, plus a security review

**Copy-from:** `guild/src/runner-steps.ts` (`addWorktree`, `mainCommit`), `guild/src/gate.ts` (`changedFiles`), `guild/src/git-safe.ts`, `guild/src/sandbox.ts` (`projectBinds`, `gitCommonBind`), `guild/src/gate-seams.ts` (the base checkout), `guild/test/runner-box-escapes.test.ts` and `runner-box-homes.test.ts` (the forgery tests this ticket must keep passing).

**Seam:** `guild run` against a fixture Project (with and without a local bare repo as `origin`) and the stub Adapter, where the Worker stub tries each forgery inside its Box: moving `main` and another Ticket's branch, a replace ref over the base tree, overwriting an object file of the base tree in its copy, and a `.gitattributes` filter in its copy. Catches: the Master's copy or another Ticket's branch changed, an edited file hidden from the scope check, any command from the copy's config run outside the Box, a Ticket started from a stale `main`. Misses: GitHub's real fetch (ticket 13).

- [ ] Each Ticket's folder is a full clone sharing no files with the Master's copy, on branch `guild/<ticket>` at the base
- [ ] With an `origin`, the base is `origin/main` after a fetch; a merge made on the remote before the Ticket starts is in its base
- [ ] Nothing a Box does changes the Master's copy: its `main`, its other branches and its objects are the same after a run in which the Worker stub tries to move them
- [ ] An edited file is reported changed even when the copy's objects or refs were forged to hide it (replace ref, overwritten object file)
- [ ] A filter or other command named in the copy's config or `.gitattributes` never runs outside the Box
- [ ] Red-on-base and lint still work, and all of tickets 14 and 15's escape tests still pass (adapted to copies where they named worktrees)
- [ ] Docs that say "worktree" for a Ticket's workspace (GLOSSARY, AGENTS.md, guild/README.md, ADR 0008, roles and Playbooks) say "the Ticket's copy" where it changed
- [ ] `npm test` passes
