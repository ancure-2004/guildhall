# 07: Rail: PreToolUse

**What to build:** the first Rail. `guild` reads a PreToolUse hook's JSON and answers allow or deny: an edit outside the current Role's allowed files is denied with a one-line reason, and any write to the Backlog is denied for every Role.

**Blocked by:** 02, 04

**Status:** ready-for-agent

**Model hint:** opus

- [ ] Tests send hook JSON into `guild` and assert allow or deny for each Role, using ticket 04's allowed-files data
- [ ] Backlog writes are denied for all four Roles
- [ ] Deny output is one line the Worker can act on
- [ ] One hook entry point in `guild` that tickets 08 and 09 extend
