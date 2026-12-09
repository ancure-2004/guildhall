Adapter files: harness-specific wiring (hook registration, skill install paths, Box launch) for `agy`, `claude-code`, and `opencode`, plus `shared/` for cross-adapter helpers (`throwaway-home.ts`, `install-types.ts`, `claude-code-skills.ts`). Cross-vendor imports between `agy/`, `claude-code/`, and `opencode/` are blocked by ESLint (`eslint.config.js`).

Before changing anything harness-facing, read that adapter's `FACTS.md` (`agy/FACTS.md`, `claude-code/FACTS.md`, `opencode/FACTS.md`); when a fact changes, update it there with the evidence.

## Supported Adapters

| Adapter | `guild adapter install` | `home-hooks` / `worker-hooks` | Worker Launch & Auth |
|---|---|---|---|
| `agy` | `~/.gemini/config/plugins/guildhall/`, `~/.gemini/config/skills.json`, `~/.claude/skills/pstack-<skill>` | `.agents/hooks.json` (git-hidden) | `agy --new-project --agent <role> --model <model> --dangerously-skip-permissions -p "<prompt>"` inside `bwrap`/`sandbox-exec` with read-only Guild login token copy |
| `claude-code` | `~/.claude/skills/` (no `~/.claude/agents/`) | `.claude/settings.local.json` (git-hidden) | `claude -p --dangerously-skip-permissions --agents <json> --agent <role> [--model <model>]` inside `bwrap`/`sandbox-exec` with `ANTHROPIC_API_KEY` via Worker-only `allowEnv` |
| `opencode` | `~/.config/opencode/skills/` symlinks | `.opencode/plugin/guildhall.ts` + `.opencode/opencode.json` | `opencode run --standalone --auto --archived --agent <role> [--model <model>]` inside `bwrap`/`sandbox-exec`; works with provider API keys (`allowEnv`) or with zero auth files/API keys for free/local models |

## Notes

- **Config & Runner:** `guild.config.json` sets `adapter` (default `"claude-code"`) and optional `reviewer.adapter` (defaults to `adapter`). `GUILD_ADAPTER` overrides `adapter` at runtime.
- **Box security:** `guild/src/sandbox/sandbox.ts` strips secrets from the environment (forwarding `allowEnv` only to Workers, never to the Gate) and masks private user directories including `.config/opencode` and `.local/share/opencode`.
- **Hooks:** All three adapters route through `guild hook <event> --harness <agy|claude-code|opencode>` (defaulting to `agy`) and `guild home-rail --harness <...>`.
