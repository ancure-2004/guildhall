# 08: Turn budget

**What to build:** guild counts a Worker's turns from the hook payloads. At the warning (40) the Worker gets one message: "you are at 40 of 80 turns; finish, or stop Blocked naming what is left". At the hard stop (80) PreToolUse denies every tool with that reason, and the Runner stops the agy process if it has not exited within a minute. A Ticket that hits the hard stop is Blocked "too big, split it", with no further Attempt. Turns used go to the outcome log.

**Blocked by:** 03

**Status:** proposed, waiting for the Master's approval

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/hook/post-invocation.ts` (delivering a message), `guild/src/hook/pre-tool-use.ts`.

**Seam:** hook JSON sent into guild's handlers with rising step numbers, and `guild run` with a stub Worker that hangs. Catches: the warning once, the deny at 80, the process stop, Blocked without another Attempt. Misses: how agy counts steps across a continuation (checked in ticket 12).

- [ ] The warning arrives once, at the configured number
- [ ] From the hard-stop number every PreToolUse is denied with the reason
- [ ] A stub Worker that never exits is stopped about a minute after the hard stop
- [ ] The Ticket is Blocked "too big, split it", no new Attempt, turns in the outcome log
- [ ] `npm test` passes
