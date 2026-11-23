Adapter files: harness-specific wiring (hook registration, skill install paths); agy is the first.

- `guild adapter install agy` runs `agy/install.ts`: Rails as hooks and one agent per Role in the plugin `~/.gemini/config/plugins/guildhall/`, the Home's `skills/` added to `~/.gemini/config/skills.json`, and `claude-code/skills.ts` links the skills into `~/.claude/skills/pstack-<skill>`. Safe to rerun; never replaces what isn't guild's.
- Launch a Worker as `GUILD_ROLE=<role> GUILD_TICKET=<id> GUILD_BASE=$(git rev-parse HEAD) agy --agent <role>`.
