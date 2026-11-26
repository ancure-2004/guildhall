# 14: Close the Box's escape routes

**What to build:** code running in the Box (a Worker, `./setup`, a Seam test, `./verify`) cannot act outside it or after it. The security review of ticket 06 (2026-11-26) found two holes that date from Day 3, plus weaker spots:
1. **Escaping processes.** A boxed program can start a process in its own session (`setsid ... &`) and exit; the process keeps running inside the Box with network and write access, and can change the worktree after the Worker ends and before the Gate checks it. Every boxed step's whole process tree must end when the step ends (for example bwrap's own PID namespace, which ends with its first process).
2. **git run outside the Box, hijacked from inside it.** Boxed code can rewrite the worktree's `.git` pointer file to a fake git dir whose config names a command (`core.fsmonitor` and the like). The Runner later runs `git` outside the Box in that worktree, and git runs the command, outside the Box. Before every git call the Runner makes outside the Box, the worktree's `.git` must point at the Project's real common dir, and config settings that run commands must be switched off for that call.
3. **Weaker spots:** package-manager and cloud credentials in the home folder (`~/.npmrc`, `~/.pypirc`, cargo credentials, cloud SDK config, the Worker harness's own login files outside its throwaway copy) are hidden in the Box; secret-looking environment names (`*_KEY`, `*_DSN`, `DATABASE_URL`, and the like) are filtered; the private fallback setup command runs boxed too; the Builder Role may not edit a Project's root `./verify` or `./setup` (as it may not edit `verifier/`).

**Blocked by:** 06, 07 (both change how boxed steps and Workers end)

**Status:** ready-for-agent

**Model hint:** sonnet, checked by the Chief, plus a security review (the Master approved, 2026-11-26)

**Copy-from:** `guild/src/sandbox.ts` (the Box's options, the secret filter, the hidden paths), `guild/src/git-guard.ts` (Day 3's read-only git guards), `adapters/agy/worker.ts` (the Worker's Box), `guild/test/runner-box-hardening.test.ts` (how Day 3's escapes were proved closed).

**Seam:** `guild run` and the Gate against a fixture Project whose boxed code tries each escape: a `setsid` background loop that writes a file after its step ends, a rewritten `.git` with a fake config that names a command, reads of planted credential files in a temp HOME, a secret-named variable, and a Builder edit to `./verify` and `./setup`. Catches: each escape still working. Misses: escapes nobody has thought of (the security review looks for them; new ones become Checks).

- [ ] A process a boxed step starts in its own session is gone when the step ends, and the file it would write later never appears
- [ ] A process that leaves its group without a new session (`bash -m`, `setpgid`) is gone too when the step ends (ticket 07's security review)
- [ ] A rewritten `.git` pointing at a fake config never runs its command: the Runner refuses the worktree (the Ticket is Blocked, naming the file) or runs git with command-running settings switched off
- [ ] Planted `~/.npmrc`, `~/.pypirc`, cargo credentials and cloud SDK config are not readable in the Box
- [ ] Variables named like `*_KEY`, `*_DSN` and `DATABASE_URL` do not reach boxed code
- [ ] The private fallback setup command runs boxed
- [ ] A Builder edit to the root `./verify` or `./setup` is refused by the Rail and by the Gate's scope check
- [ ] A real agy Worker still runs inside the changed Box (one manual run, noted in the Comments, since tests use the stub Adapter)
- [ ] `npm test` passes
