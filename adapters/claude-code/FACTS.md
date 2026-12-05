# Claude Code (`claude`) Facts

Verified against installed `claude --version` (`2.1.332 (Claude Code)`) and `claude --help`.

Note: Live LLM runs are skipped on the Claude Free plan; CLI flags and hook schemas are verified from `claude --help` and Claude Code hooks documentation.

## Worker Launch Flags

- `-p, --print`: non-interactive print mode, exits when done.
- `--dangerously-skip-permissions`: bypass permission prompts inside the isolated Box.
- `--agents <json-or-file>`: inline JSON (or file) defining custom agents (`{ "<role>": { "description": "...", "prompt": "..." } }`).
- `--agent <agent>`: selects the active agent/Role for the session.
- `--model <model>`: selects the model for the session (e.g. `sonnet`, `haiku`).

## Hook Configuration & Payloads

- Project-local hooks live in `.claude/settings.local.json` (git-hidden via `.git/info/exclude`).
- `PreToolUse` input: `{ session_id, hook_event_name: "PreToolUse", tool_name, tool_input }`.
- `PreToolUse` output: `{ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow" | "deny", permissionDecisionReason?: string } }`.
- `PostToolUse` output: `{ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: string } }`.
- `Stop` output on Gate refusal: `{ decision: "block", reason: string }`.

## Auth

- Read-only/throwaway copy of `~/.claude/.credentials.json` and `~/.claude.json` when present, plus `ANTHROPIC_API_KEY` via Worker-only `allowEnv` in `boxedCommand`.
