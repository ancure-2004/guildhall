# OpenCode (`opencode`) Facts

Verified against installed `opencode v2.4.3` (`opencode --version` and `opencode run --help`).

## Worker Launch Flags

- `opencode run`: non-interactive run.
- `--standalone`: run with a private server instead of the background service.
- `--auto`: auto-approve permissions that are not explicitly denied.
- `--archived`: create the session archived so it stays out of session lists.
- `--agent <name>`: agent/Role to use.
- `--model, -m <provider/model>`: model to use (optional; omitted when unset so OpenCode uses its configured/free default).

## Skills, Plugin Bridge, & Config

- Skills: `~/.config/opencode/skills/<name>` symlinks to Home `skills/<name>`.
- Project-local plugin bridge: `.opencode/plugin/guildhall.ts` (`tool.execute.before` -> `guild hook pre-tool-use --harness opencode` or `guild home-rail`; `tool.execute.after` -> `guild hook post-tool-use --harness opencode`).
- Project-local Role config: `.opencode/opencode.json` (`agent.<role>.prompt`).

## Auth & No-Login Mode

- Works both with provider API keys (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`) via Worker-only `allowEnv` and with zero auth files/API keys for free/local models.
- Post-exit Gate runs per ADR 0007.
