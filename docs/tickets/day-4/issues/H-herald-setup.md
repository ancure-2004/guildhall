# H: herald setup (herald repo)

**What to build:** herald gets ready for Guild's worktrees, in one small herald branch the Chief writes in Claude Code with the Master watching (no Worker can run before setup exists), merged by the Master:
- `./setup` at herald's root: the backend venv with its dev install, the frontend's and the Verifier's `npm ci`. Not the engines: the Verifier does not use them, which saves about 1.2 GB per worktree.
- `*.egg-info` in `.gitignore`, so an editable install no longer makes the Verifier run every journey (closes the Backlog Request about it).
- herald's list of server-start commands (`uvicorn`, `start.sh`, the frontend dev server, and the like) in the file ticket 07 reads.

**Blocked by:** 07 (for the server list's file format); `./setup` and `.gitignore` can land earlier

**Status:** ready-for-human (built; PR open, waiting for the Master's merge)

**Model hint:** the Chief in Claude Code, the Master watching

**Copy-from:** herald's `./verify` (an entry script at the root) and its Card's "Worktree setup (once)" commands.

**Seam:** a fresh herald worktree: run `./setup`, then `./verify`. Catches: a missing install step, an `*.egg-info` folder showing in `git status`, setup touching anything outside the worktree. Misses: setup on the other laptop (checked the first time a Ticket runs there).

- [x] In a fresh herald worktree, `./setup` then `./verify` passes, and `git status` is clean
- [x] `./setup` installs no engine dependencies, and its time and disk use are noted in the herald Card
- [x] herald's server list matches ticket 07's format and names every way herald's apps are started
- [x] The herald Card's delivery line says "Guild script" instead of `no-mistakes`
- [ ] The Master merged the branch; the egg-info Request is closed

## Comments

**Built 2026-11-27 (the Chief, the Master watching):** herald branch `chore/guild-setup`, PR #13. In a fresh clone under `projects/`: `./setup` exit 0 in 116 s, about 745 MB (backend venv 257 MB, frontend 436 MB, verifier 52 MB), engines left out; `./verify` exit 0 in about 150 s; `git status` clean. The first `./verify` run left three tracked files changed (two engine batch files rewritten by the backend tests, and `frontend/next-env.d.ts` rewritten by the Next dev server), which would fail every herald Ticket at the Gate's re-check after the last step; the PR also makes herald's Verifier put back any tracked file its checks changed that was clean before them (never a file the Worker changed), with two new Verifier tests (178 pass). Servers listed: `uvicorn`, `start.sh`, `npm run dev`, `npm start`, `npm run start`, `next dev`, `next start`. The real home folder was untouched by `./setup`.
