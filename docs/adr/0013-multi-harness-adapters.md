# Multi-harness Adapters with a harness-neutral Rail core

Guildhall's Rails, Runner, and Box are currently coupled to `agy`'s hook JSON shapes, global plugin layout, and dedicated Guild login folder. We decided to keep all Rail logic harness-neutral behind a per-Adapter input/output codec (`guild hook <event> --harness <name>`, defaulting to `agy`), select the active Adapter (`agy`, `claude-code`, or `opencode`) in `guild.config.json` (with an optional `reviewer.adapter`), and let each Adapter manage its own Box auth and Worker launch while Cloud Workers remain `agy`-only for now.

## Considered Options

- **Duplicate Rail logic per harness**: Rejected because allowed-files, turn-budget, lint, and Gate rules would drift across harnesses.
- **Separate `guild login` flow for every harness**: Rejected because `claude-code` (OAuth or `ANTHROPIC_API_KEY`) and `opencode` (saved provider auth, provider API keys, or no-login free/local models) already have native auth paths; mounting read-only/throwaway harness auth state and a Worker-only `allowEnv` list inside the Box preserves isolation without extra login machinery.
- **Hack a blocking Stop hook into OpenCode's `session.idle` event**: Rejected because OpenCode's `session.idle` event cannot synchronously block exit; the Runner's post-exit Gate (ADR 0007) already checks every Worker's work and retries on refusal.
- **Install Claude Code Role agents globally into `~/.claude/agents/`**: Rejected because passing Role definitions at Worker launch (`--agents` + `--agent <role>`) keeps Workers self-contained and avoids colliding with the Master's personal Claude Code agents.

## Consequences

- `guild hook` and `guild home-rail` stay harness-neutral; adding a new harness requires only a small codec, hook/plugin installer, and Boxed Worker launcher under `adapters/<harness>/`.
- `sandbox.ts` masks `~/.config/opencode` and `~/.local/share/opencode` for every Box, and exposes a narrow Worker-only `allowEnv` option (never passed to Gate steps) for provider API keys.
- `opencode` Workers work both with and without login or API keys (supporting free/built-in and local models).
- `fingerprint.ts` and `runner/alarm.ts` check a harness's global plugin directory only when the active Adapter uses one, so `claude-code` and `opencode` users do not need `agy` installed.
- Each Adapter supplies its own default Reviewer models when `guild.config.json` omits them (`agy`: `gemini-4-hydrogen-medium`/`gemini-4-hydrogen-low`, `claude-code`: `sonnet`/`haiku`, `opencode`: omit `--model` to use OpenCode's configured default).
