# 13: Close the shell gap

**What to build:** a Worker can't get around its Role's key card by using a shell command instead of a file tool. Two layers:

1. **The Gate's first real check.** When a Worker says it is done, the Gate compares the Worker's branch with its base commit and refuses completion if any changed file is outside the Role's allowed files (same rules as Rail 1: `roles/<role>.json` plus `roles/home.json`). This catches every route a file could have been changed by, shell included. The refusal reason names each offending file, and the Worker is told to undo those changes. The base commit reaches the Gate the same way the Role and Ticket do (an env var set at launch, e.g. `GUILD_BASE`); with no base, the check can't run and says so instead of passing.
2. **Protect the Rails themselves.** Rail 1 denies, for every Role, shell commands that touch agy's hook, plugin or agent config (the Home's `guildhall` plugin folder, agy's global config folder, a workspace `.agents/` folder), so a Worker can't switch the guards off.

**Blocked by:** 07, 09, 10

**Status:** ready-for-agent

**Model hint:** opus

- [ ] A Builder branch that changed `eslint.config.js` (by any means) is refused at the Gate with a one-line reason; an allowed-only branch is not refused
- [ ] Refusal uses the existing Stop loop guard (no endless loop)
- [ ] Missing base commit: no pass is recorded and the reason says why
- [ ] Shell commands touching agy's hook/plugin/agent config are denied for every Role
- [ ] Tests only through the `guild` seam with the fixture Project; Role-matching logic shared with Rail 1, not duplicated
