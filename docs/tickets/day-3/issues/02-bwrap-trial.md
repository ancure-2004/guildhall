# 02: bwrap trial (real agy, one tiny run)

**What to build:** proof that agy runs inside `bwrap` the way ADR 0008 needs, before anything is built on it. A small launch script (kept for ticket 11) starts agy inside `bwrap` in a throwaway git repo: the repo writable, the rest of the filesystem read-only, agy with its own throwaway state folder that still lets it log in, network on. One Flash Low run, run by the Chief with the Master's OK, asks the Worker to edit a file in the repo and to `touch` a file in `$HOME`.

**Blocked by:** none

**Status:** proposed, waiting for the Master's approval

**Model hint:** Chief by hand (Flash Low for the Worker; a few minutes of quota)

**Copy-from:** the launch command in `AGENTS.md` (Runner stub) and ticket 12 of Day 1 (how the sandbox was probed).

- [ ] agy starts, logs in and finishes inside `bwrap`; the edit in the repo lands
- [ ] The `touch` in `$HOME` fails, and nothing in the Home, `~/.gemini` or the agy plugin changed (checked by listing before and after)
- [ ] The Worker hooks in the repo still fire inside the box (seen in `GUILD_HOOK_LOG`)
- [ ] Nothing left behind: the agy project file and probes deleted
- [ ] Findings appended to `adapters/agy/FACTS.md`; if agy can't run inside `bwrap`, stop and ask the Master before going on
