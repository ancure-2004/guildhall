# 12: Proved end to end

**What to build:** one tiny real Ticket on a throwaway Project (a small git repo with a fake `./verify` and one Seam test), run with `guild run` on Flash Low, start to finish: `guild ticket add`, Worker inside `bwrap`, Gate steps in order, Ticket held, outcome log, FOUND filed, `guild today` live. Then `AGENTS.md` moves the Runner and the Gate to "Built so far" (Reviewer still a stub) and replaces the hand launch with `guild run`, and the README records how it went.

**Blocked by:** 01-11

**Status:** proposed, waiting for the Master's approval

**Model hint:** Chief by hand, the Master's OK before the run (Flash Low; a few minutes of quota)

- [ ] The real run ends held, with Evidence in `evidence/<ticket>/` and one outcome-log line
- [ ] One planted failure (the Verifier fails once) gives a second Attempt that sees the report
- [ ] Nothing outside the throwaway worktree changed; no agy project file left
- [ ] `AGENTS.md` updated and still under 150 lines
- [ ] `npm test` passes
