# 14: Guards only in Worker folders

**What to build:** Guildhall's Rails stop touching the Master's and the Chief's agy sessions, and Workers always get a clear answer. Ticket 12's run 1 showed that agy reads a PreToolUse answer without a `decision` as deny, that `allow` means "approve without asking", and that agy's session `cwd` can be a different folder from the Worker's.

1. **Hooks move out of the global agy plugin into each Worker's folder.** `guild adapter install agy` keeps the four Role agents in the plugin but no longer registers hooks there, and removes the `guild` hook entry an earlier install wrote. A new command writes the hooks into one Worker folder: `<worktree>/.agents/hooks.json` (merged with any existing hooks file, never clobbering a Project's own entries), and adds it to that worktree's git exclude so it is never in a diff or a commit. The Runner (Day 3) will call it for every Worker; ticket 12's run 2 calls it by hand.
2. **Workers always get a decision.** PreToolUse answers `{"decision":"allow"}` when an action is fine and `{"decision":"deny","reason":…}` when not; never `{}`. Without the Worker badge (`GUILD_TICKET`), PreToolUse denies with a reason saying this folder belongs to a Guildhall Worker and Workers are started by the Runner. PostToolUse and Stop keep answering `{}` when they have nothing to say (agy's docs allow that there).
3. **The Project folder comes from a badge, not from agy.** A new `GUILD_PROJECT_DIR` (the Worker's worktree, set at launch) is the Project root for Rail 1, Rail 2 and the Gate. Missing: writes are denied and the Gate answers "not checked".
4. **Protect the guard file, narrowly.** Every Role is denied editing `.agents/hooks.json` in the Project (file tools and shell). The shell rule stops matching every `.agents` mention (herald keeps real skills in `.agents/skills/`) and matches only `.agents/hooks.json`.

**Blocked by:** 07, 08, 09, 10, 13

**Status:** ready-for-agent

**Model hint:** opus

- [ ] Installing into a temp HOME leaves no `guild` hooks in the global plugin, keeps the Role agents, and removes a `guild` hook entry left by an earlier install
- [ ] The per-Worker command writes a working `.agents/hooks.json` (each registered command reaches guild), keeps a Project's own hooks, and the file never shows in `git status`
- [ ] Every PreToolUse answer has a `decision`; tests cover allow, deny, no badge, unreadable input
- [ ] Rail 1, Rail 2 and the Gate use `GUILD_PROJECT_DIR`; a payload `cwd` pointing elsewhere changes nothing
- [ ] `.agents/hooks.json` edits denied for every Role; `ls .agents/skills` in a shell is not denied
- [ ] Tests only through the `guild` seam, temp HOME and fixture Projects; no real agy
