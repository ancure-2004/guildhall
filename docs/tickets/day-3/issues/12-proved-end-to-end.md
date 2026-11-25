# 12: Proved end to end

**What to build:** one tiny real Ticket on a throwaway Project (a small git repo with a fake `./verify` and one Seam test), run with `guild run` on Flash Low, start to finish: `guild ticket add`, Worker inside `bwrap`, Gate steps in order, Ticket held, outcome log, FOUND filed, `guild today` live. Then `AGENTS.md` moves the Runner and the Gate to "Built so far" (Reviewer still a stub) and replaces the hand launch with `guild run`, and the README records how it went.

**Blocked by:** 01-11

**Status:** done

**Model hint:** Chief by hand, the Master's OK before the run (Flash Low; a few minutes of quota)

- [x] The real run ends held, with Evidence in `evidence/<ticket>/` and one outcome-log line
- [x] One planted failure (the Verifier fails once) gives a second Attempt that sees the report
- [x] Nothing outside the throwaway worktree changed; no agy project file left
- [x] `AGENTS.md` updated and still under 150 lines
- [x] `npm test` passes

## Comments

**Run 2026-11-26** (the Chief, the Master's go-ahead; real agy, `gemini-3.8-flash-low`). A throwaway Project `proof` in the Chief's scratchpad (`GUILD_PROJECTS_DIR`): `src/greet.sh` prints `hello`, an unused `src/old.sh`, and a fake `./verify` that fails its first run on purpose, then checks the greeting. Ticket `PROOF-01` (Builder, feature, `red-on-base: yes`, Seam test `sh tests/test_greet.sh`) asked for `hello, guildhall`, a Seam test, and `src/old.sh` listed under FOUND, not fixed. `guild ticket add`, then `guild run PROOF-01`.

Result, about 2 minutes, `guild run` exit 0:
- Attempt 1: the Worker added `tests/test_greet.sh` and fixed `src/greet.sh` (two commits); Seam tests passed, red-on-base passed (the test fails on the base commit), `./verify` failed as planted. Attempt 2: a fresh Worker with the Gate report ("The Seam tests pass but the Verifier fails, so the bug is between the Seam and the screen"); `./verify` passed; the Ticket is held.
- Outcome line: 2 Attempts, Verifier exits [1, 0], 27 turns (22 + 5), held. Evidence in `evidence/PROOF-01/attempt-1|2/`. The throwaway agy copies were deleted.
- Nothing outside the Box changed: the real `~/.gemini/config/projects/` kept its 2 files, nothing in `~/.gemini/config` or `~/.config/antigravity` changed, no new file in `$HOME`, the Home's `git status` stayed clean, no process left.
- agy ran inside the Box with every Box rule in place (masked private folders, stripped env, read-only `.git` guards): login, file edits, shell commands and commits all worked.

Found, for later:
1. **The FOUND item was filed twice**: each Attempt worded it differently ("is not used by anything" / "is unused by anything in the project"), and filing dedupes only exact text. Fix: file a Ticket's FOUND items once, from its last Attempt, when it ends.
2. **The Worker's log holds only agy's final message** (agy `-p` prints just that), so it can't show whether Attempt 2 read the Gate report (5 tool calls, then "I am done"). `guild peek` and the retro will need the tool calls: record them per Attempt (the hooks already see each one).
3. The test suite takes about 5 minutes and runs on every commit, docs-only ones included: the Master asked to discuss making the loop faster.

The proof Ticket stays in the Backlog as held, with the two FOUND Requests, until the Master says what to do with them.
