# 02: The Gate re-runs `./setup` before `./verify`

**What to build:** the Gate never runs a Project's `./verify` on tools a Worker could have changed. Today `./setup` runs once, before the Worker; the Worker can then change what setup installed (for example `node_modules` or the backend's virtual environment) from the shell, and `./verify` runs on that. Before the Gate's `./verify` (and the before run of a `visual: yes` Ticket), the Gate re-runs the Project's `./setup` inside the Box in the Ticket's copy, or proves the installed tools are unchanged since setup and skips it. The full Request (read it with `guild request show`, ticket 01) says which; pick the cheaper one that holds, and say why in the Comments. A failing or hung re-run Blocks the Ticket like a failing first setup.

**Blocked by:** 01 (the full Request text)

**Status:** done

**Model hint:** sonnet, plus a security review (the Box)

**Copy-from:** `guild/src/runner-prepare.ts` (the first `./setup` in the Box), `guild/src/gate.ts` (where `./verify` runs), `guild/test/runner-project-setup.test.ts`.

**Seam:** `guild run` with the stub Adapter against a fixture Project whose `./setup` writes a tool file and whose stub Worker changes that tool file from the shell to make the fake Verifier pass. Catches: `./verify` running on the Worker's changed tools, a re-run outside the Box, a failing re-run not Blocking. Misses: real herald setup time (about a minute per Ticket; noted in the Comments).

- [x] A Worker's change to what setup installed never reaches `./verify`: the Gate re-runs setup (or proves the tools unchanged) first
- [x] The re-run is boxed like the first setup, in the Ticket's copy, in the Verifier queue
- [x] A failing or hung re-run Blocks the Ticket with its last output lines, and no further Attempt
- [x] A Project with no `./setup` and no fallback is unchanged
- [x] `npm test` passes

## Comments

**Design choice.** Re-run setup, but only after clearing what it installed. Re-running `./setup` over the old folders is not enough: `npm ci` wipes `node_modules` itself, but a venv install may leave an edited file in place, and any extra file a Worker planted (a `.pth`, a `sitecustomize.py`, a `.venv/bin` shim) is never touched. So `guild/src/gate-reinstall.ts` first removes every file the copy holds that the base does not have and the base's own `.gitignore` files ignore (the list `copyChanges` already makes, now exposed as `CopyChanges.ignored`, read again at that moment so a Seam test's late tampering is seen), then runs the Project's setup (own `./setup`, else the private fallback) boxed exactly like the first one. Links are removed, never followed; a folder the Worker made unwritable is made writable first. A Project with neither setup is left alone (nothing could restore the tools). The "prove unchanged" option was rejected: hashing `node_modules` and a venv is slow, brittle (timestamps, pyc files) and a proof we would have to trust; a rebuild from the lockfile is simpler and stronger. A "fresh place" (setup in a new checkout) was rejected too: it costs the same setup time plus copying the branch in, and `./verify` would no longer run in the Ticket's copy.

**What each criterion became.**
- A Worker's change never reaches `./verify`: `reinstall` runs in `projectSteps` (`runner-gate.ts`) right before every `./verify` run (also the re-run after exit 2, since `./verify`'s own run could tamper), after the Seam steps. Tests: an overwritten tool, a planted extra file, and a Seam test that rewrites a tool all fail at the Verifier; an honest Ticket is held.
- Boxed, in the copy, in the Verifier queue: it calls `runSetup` (same box, same binds, throwaway HOME, Gate step timeout) from inside the queue.
- A failing or hung re-run Blocks with `project setup failed before ./verify: ./setup exit 3: <last lines>` (or `timed out after N ms`), no further Attempt; both tested (attempts stay 1 of 3).
- No `./setup` and no fallback: unchanged; a Worker's ignored file is still there and `./verify` sees it (tested).
- `npm test`: the Chief runs the full suite at push time; the new file, the setup, Gate and escape tests pass here.

**Cost per Ticket.** One extra setup per `./verify` run (about 2 minutes for herald, a few seconds for the Home), plus clearing the ignored files; the shared package cache keeps the downloads cheap. It is inside the Verifier queue, so other Tickets' Verifier runs wait that much longer.

**Files.** `guild/src/gate-reinstall.ts` (new owner of the removals, registered in `eslint.config.js` FILE_OWNERS), `guild/src/runner-gate.ts`, `guild/src/copy-changes.ts` (`ignored`), `guild/src/runner-steps.ts` (`ownSetup` exported), `guild/README.md`, test `guild/test/runner-gate-setup.test.ts`.

**Risks for the security review.** (1) The shared package cache `<state>/runs/<ticket>/cache` is writable by Seam tests (Worker-authored code), so a poisoned cache could feed the re-run; npm checks lockfile integrity, pip does not unless the Project uses hashes. Not changed here; a fresh cache for the re-run would close it at the cost of a full download. (2) A setup that rewrites a tracked file now fails the Attempt at the end-of-Gate fingerprint check. (3) Setup network access is as before (the box has network on). (4) Tools installed outside the copy (the Home's PATH) are read-only in the box and not covered.

### Review fixes

1. **Order.** The Gate now does the cheap scope check, then waits for the Verifier queue, then clears and re-runs setup, then lint, then the Seam steps, then clears and re-runs setup again right before each `./verify` run. A tampered linter no longer passes lint (test: the ignored linter replaced by one that exits 0 still fails lint). Cost: lint now waits for the queue and a refused lint holds it for one setup.
2. **Self-restoring scripts.** Before each re-run, any root `setup`, `verify` or `checks/` file that differs from the base and that the Role may not change (judged with the Role's own allowed files, so a Check-maker may still change `checks/`) Blocks the Ticket naming the file. Tests: a Seam test rewriting `./verify`, and one rewriting `./setup` to plant a tool.
3. **Package cache.** `emptyCache` (in `runner-home.ts`, the cache's owner) empties `<state>/runs/<ticket>/cache` before each re-run. Cost: packages are downloaded again on every re-run (herald: its first setup also pays this once more, so expect roughly 2 minutes per setup, about 4 per Attempt). Test: a poisoned cache entry is gone before setup.
4. **DoS.** More than 200000 ignored files Blocks with "too many ignored files to clear" (`GUILD_IGNORED_FILES_CAP` lowers it for tests).
5. **Standards.** GLOSSARY "Project setup" says the Gate re-runs it; the runner-gate.ts header is rewritten; `reinstallOrBlock` replaces the duplicated block; `runner-steps.ts` now has `setupPlan` (the one place that picks own, fallback or none) used by `runSetup` and `reinstall`, so `hasSetup` is gone; the result variables are `blocked`/`rerunBlocked` (a later `failure` of the Verifier is in the same scope).
6. **Visual before run.** It makes its own checkout and runs its own setup (`gate-before.ts`); the new test in `runner-gate-setup.test.ts` shows the base run's tools say `real` after a Worker tampered with the Ticket's copy.

The setup-twice tests mark their second run in the copy's `.git` (the cache is now emptied each time).

### Review fixes, second pass

1. **Symlinked scripts.** The guard now refuses a changed `setup`, `verify` or `checks/*` that is a link, missing, or behind a linked folder (`reachableWithoutLinks`) before it asks the Role's allowed files (which resolve links).
2. **Setup inputs and every other tracked file.** The Gate lists the copy's changes after the first re-run and lint; right after the Seam steps, before the second re-run, it lists them again and Blocks on ANY difference: "a Seam step changed the Ticket's files: <file>". This closes a rewritten or linked `verify`/`setup`, and an edited lockfile or manifest, generically. Cost: a Seam test may no longer leave a tracked or new non-ignored file behind (ignored output is fine, and is cleared). Tests: a link-swapped `verify`, a rewritten `verify` and `setup`, and an edited `deps.txt` that setup reads, each Block.
3. **Locked cache.** `emptyCache` unlocks (u+rwx, never following links) each folder before removing it; test: a 000 folder in the cache.
