# 14: Close the Box's escape routes

**What to build:** code running in the Box (a Worker, `./setup`, a Seam test, `./verify`) cannot act outside it or after it. The security review of ticket 06 (2026-11-26) found two holes that date from Day 3, plus weaker spots:
1. **Escaping processes.** A boxed program can start a process in its own session (`setsid ... &`) and exit; the process keeps running inside the Box with network and write access, and can change the worktree after the Worker ends and before the Gate checks it. Every boxed step's whole process tree must end when the step ends (for example bwrap's own PID namespace, which ends with its first process).
2. **git run outside the Box, hijacked from inside it.** Boxed code can rewrite the worktree's `.git` pointer file to a fake git dir whose config names a command (`core.fsmonitor` and the like). The Runner later runs `git` outside the Box in that worktree, and git runs the command, outside the Box. Before every git call the Runner makes outside the Box, the worktree's `.git` must point at the Project's real common dir, and config settings that run commands must be switched off for that call.
3. **Weaker spots:** package-manager and cloud credentials in the home folder (`~/.npmrc`, `~/.pypirc`, cargo credentials, cloud SDK config, the Worker harness's own login files outside its throwaway copy) are hidden in the Box; secret-looking environment names (`*_KEY`, `*_DSN`, `DATABASE_URL`, and the like) are filtered; the private fallback setup command runs boxed too; the Builder Role may not edit a Project's root `./verify` or `./setup` (as it may not edit `verifier/`).

**Blocked by:** 06, 07 (both change how boxed steps and Workers end)

**Status:** done (the manual agy run: PROOF-05, Comments)

**Model hint:** sonnet, checked by the Chief, plus a security review (the Master approved, 2026-11-26)

**Copy-from:** `guild/src/sandbox.ts` (the Box's options, the secret filter, the hidden paths), `guild/src/git-guard.ts` (Day 3's read-only git guards), `adapters/agy/worker.ts` (the Worker's Box), `guild/test/runner-box-hardening.test.ts` (how Day 3's escapes were proved closed).

**Seam:** `guild run` and the Gate against a fixture Project whose boxed code tries each escape: a `setsid` background loop that writes a file after its step ends, a rewritten `.git` with a fake config that names a command, reads of planted credential files in a temp HOME, a secret-named variable, and a Builder edit to `./verify` and `./setup`. Catches: each escape still working. Misses: escapes nobody has thought of (the security review looks for them; new ones become Checks).

- [x] A process a boxed step starts in its own session is gone when the step ends, and the file it would write later never appears
- [x] A process that leaves its group without a new session (`bash -m`, `setpgid`) is gone too when the step ends (ticket 07's security review)
- [x] A rewritten `.git` pointing at a fake config never runs its command: the Runner refuses the worktree (the Ticket is Blocked, naming the file) or runs git with command-running settings switched off
- [x] Planted `~/.npmrc`, `~/.pypirc`, cargo credentials and cloud SDK config are not readable in the Box
- [x] Variables named like `*_KEY`, `*_DSN` and `DATABASE_URL` do not reach boxed code
- [x] The private fallback setup command runs boxed
- [x] A Builder edit to the root `./verify` or `./setup` is refused by the Rail and by the Gate's scope check
- [x] A real agy Worker still runs inside the changed Box (one manual run, noted in the Comments, since tests use the stub Adapter)
- [x] `npm test` passes

## Comments

Done 2026-11-26 (Sonnet builder), except the manual agy run, which the Chief runs (tests use the stub Adapter; no real agy ran, to spare quota). What each escape route became:
- Escaping processes: every box (`BOX_BASE` in `guild/src/sandbox.ts`) starts with `--unshare-pid`, so the step's first process is the namespace's init and everything it started, in any session or group (`setsid`, `bash -m`), ends with it. This covers the Gate steps, `./setup`, the private fallback setup and the Worker's Box (same `boxedCommand`); the fresh `/proc` was already bound. Tests: `guild/test/runner-box-escapes.test.ts`. Side effect: pids inside the Box are the Box's own, so the Verifier and `./setup` process tests now find their sleeper from the host (`sleeperAlive` in `runner-setup.ts`). A `setsid` leftover from `./setup` could not be shown red (it was ended some other way before the fix), so `./setup` has a PID-namespace test instead.
- git outside the Box: one door, `guild/src/git-safe.ts`. The checkout's `.git` must be a regular file `gitdir:` pointing at `<Project git dir>/worktrees/<name>`, whose `commondir` leads back to the Project's git dir and whose `gitdir` leads back to that `.git` file (main clone: the real `.git` folder); otherwise the Ticket is Blocked naming the `.git` file. Every call runs with `core.fsmonitor`, `core.hooksPath`, `core.sshCommand` and others switched off by `-c`, no system or user config (`--no-ext-diff --no-textconv` only at the diff call sites). All Runner and Gate git calls (gate.ts, gate-switched-off.ts, gate-seams.ts, runner-steps.ts, runner-servers.ts) go through it. Two tests, a rewritten `.git` and a made-up `worktrees/evil` entry; the first was red before the fix (the planted command ran).
- Credentials: `~/.npmrc`, `~/.pypirc`, cargo credentials, `~/.config/gcloud` and `~/.azure` are hidden (with the existing list); `~/.gemini` and `~/.config/antigravity` are hidden in the Gate's boxes. The Worker's Box keeps `~/.config/antigravity` (agy's login needs it, FACTS [BW]) and gets its throwaway `~/.gemini`.
- Environment: names with a whole word KEY or DSN, `DATABASE_URL` and `CONNECTION_STRING` are filtered.
- The private fallback setup command runs boxed with the same binds as `./setup`.
- Roles: the Builder and Check-maker deny the root `verify` and `setup`; the Verifier-keeper may edit root `verify`. Rail and Gate scope check both tested.

Left for the Chief: the real agy Worker run in the changed Box. Found, not fixed: the Gate's lint step (`lintChanged` in `gate.ts`, `hook/lint.ts`) runs the Project's own lint command outside the Box, which is another route and wants its own Ticket.

Full suite: 351 tests, 351 pass, 0 fail, 428 s (typecheck and lint clean).

Review fixes 2026-11-26 (Sonnet builder, Chief's reviews):
- Session sockets: every box hides `/run/user/<uid>` (tmpfs) and the docker and system D-Bus sockets (`/dev/null`); tested inside the Box. If agy needs a session socket (keyring), the Chief's manual run will show it; FACTS.md lists it as untested.
- Raw git: `gitCommonDir` is gone. The Runner passes the Project's git folder (from its own Project dir) to the Worker as `GUILD_GIT_DIR`; `projectBinds(checkout, trusted)` refuses a `.git` that does not lead back to it. `adapters/git-hide.ts` and `install.ts` go through `git-safe.ts` (the Home's own install passes no trusted dir and keeps only the switched-off config). The `.git` check is repeated at the start of every Attempt, before the Worker hooks are written; a Ticket whose `.git` was rewritten to a fake gitdir whose commondir points at another repo is Blocked naming `.git`, and the other repo is not written (tested with two Attempts). `guild/src/commands/privacy-check.ts` still runs git directly: it reads the Home's own staged files and never runs in a Worker's folder.
- Shared common dir: bound read-only; only `objects/`, `refs/`, `logs/`, `packed-refs` and the checkout's own `worktrees/<name>` are writable, with its `config.worktree` (made empty first), `gitdir` and `commondir` read-only. Tested: writes to another worktree's entry, the common `config`, `info/attributes` and a new root file fail, and `git commit` works. Linked worktrees only: a main clone is refused. A box can still write any ref under `refs/` (as the review specified).
- Home: Gate steps, `./setup` and the fallback get an empty tmpfs over the real HOME (PATH folders under it given back read-only) and `HOME=<state>/runs/<ticket>/home`, on disk (`runner-home.ts`); two older tests that expected a write to HOME to fail now expect it to land in the tmpfs. The Worker's box hides the listed agent, browser, keyring and history paths.
- Env: trailing `_PAT`, `_COOKIE`, `_SESSION` and `npm_config_*auth*` names are filtered.
- Cleanups: `node_modules` removed from git (`.gitignore` ignores the symlink); roles JSON kept to a minimal diff; ADR 0008, GLOSSARY, role files and FACTS updated; the Ctrl-C test's variable renamed. The Verifier-keeper may edit root `verify` (own commit; the Master approved it, 2026-11-26).

Re-review fixes 2026-11-26 (Sonnet builder):
- Each boxed step (`./setup`, every Seam test, red-on-base's setup, `./verify`) gets its own fresh empty HOME under `<state>/runs/<ticket>/homes/`; the shared package cache is `<state>/runs/<ticket>/cache`, named by `npm_config_cache` and `PIP_CACHE_DIR`, never HOME (`runner-home.ts`). Tested: a marker and `~/.npmrc` written by one step are not seen by the next or by `./verify`; the cache file is.
- `git-safe.ts` also sets `GIT_NO_REPLACE_OBJECTS=1`, `core.useReplaceRefs=false` and `core.commitGraph=false` for every outside-the-Box git call (`readBaseFile` included). Tested: a box that plants `refs/replace/<base tree>` over a tree with an edited `verify` no longer hides it; the scope check refuses the change. The deeper fix (one git copy per Ticket) is ticket 16; the binds are unchanged.

**Real agy check PROOF-05 (2026-11-27, after tickets 17 and 18):** held, with a readable review. Builder on `gemini-3.8-flash-low`: 1 Attempt, 15 turns, Verifier exit 0. Reviewer on `gemini-4-hydrogen-medium`: 7 turns, never refused at stop (PROOF-03 looped about ten times), filled the output template exactly (must-fix none, one suggestion, MERGE DANGER two-way, check ideas none). Both logged in from the Guild login file, read-only, with `/run/user/<uid>` hidden (no keyring, no session bus), each in its own PID namespace; no `Waiting for authentication` line. A slice of the real token was searched for in the run's records, Evidence, the outcomes and the Ticket's copy: not found. 135 s from start to held. (The test Project was rebuilt in a scratch folder: the earlier one had been cleared.)
