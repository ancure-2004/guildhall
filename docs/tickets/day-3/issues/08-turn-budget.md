# 08: Turn budget

**What to build:** guild counts a Worker's turns from the hook payloads. At the warning (40) the Worker gets one message: "you are at 40 of 80 turns; finish, or stop Blocked naming what is left". At the hard stop (80) PreToolUse denies every tool with that reason, and the Runner stops the agy process if it has not exited within a minute. A Ticket that hits the hard stop is Blocked "too big, split it", with no further Attempt. Turns used go to the outcome log.

**Blocked by:** 03

**Status:** done

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/hook/post-invocation.ts` (delivering a message), `guild/src/hook/pre-tool-use.ts`.

**Seam:** hook JSON sent into guild's handlers with rising step numbers, and `guild run` with a stub Worker that hangs. Catches: the warning once, the deny at 80, the process stop, Blocked without another Attempt. Misses: how agy counts steps across a continuation (checked in ticket 12).

- [x] The warning arrives once, at the configured number
- [x] From the hard-stop number every PreToolUse is denied with the reason
- [x] A stub Worker that never exits is stopped about a minute after the hard stop
- [x] The Ticket is Blocked "too big, split it", no new Attempt, turns in the outcome log
- [x] `npm test` passes

## Comments

**Done 2026-11-26** (Haiku subagent in its own worktree, built in parallel with ticket 07, merged by the Chief; Matt's two-axis review; the kill step as a follow-up once 07 made the Runner non-blocking). A turn is one tool call, counted by the PreToolUse Rail in the Worker's own `GUILD_STATE` (`turns.log`): agy's `stepIdx` also counts model steps (H-01: 21 steps for 11 tool calls), so it is not used. `guild/src/turn-budget.ts`; the warning shares PostInvocation's one message with lint findings; past the hard stop every tool is denied, the Runner stops a Worker still running 60 s later (its whole process group), and the Ticket is Blocked "too big, split it" with no further Attempt. Each Worker's output now streams to its `worker.log` (readable live), with only the last 1 MB kept in memory.
