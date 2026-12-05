---
title: Multi-Harness Adapters - local Chief and Worker support for claude-code and opencode
labels: [needs-triage]
status: draft
created: 2026-12-05
---

## Problem Statement

Guildhall currently supports only `agy` as a full Chief and Worker Adapter: `guild/src/adapter.ts`, `guild/src/hook/`, `guild/src/fingerprint.ts`, `guild/src/runner/`, and `guild/src/config.ts` hardcode `agy` paths, hook JSON shapes, global plugin checks, and `gemini-*` default Reviewer models. Users who want to run Guildhall with Claude Code (`claude-code`) or OpenCode (`opencode`) cannot use them for local Chief or Worker sessions.

## Solution

Refactor the shared Adapter seam so all Rail logic stays harness-neutral, then add full local Chief and Boxed Worker Adapters for **`claude-code`** and **`opencode`** (ADR 0013):

- **Canonical Adapter names:** `agy`, `claude-code`, `opencode` (and `none` in `guild init --adapter`; passing `claude` fails with a clear hint pointing to `claude-code`).
- **Config (`guild.config.json`):** Add top-level `adapter` (default `"agy"`, overridable by `GUILD_ADAPTER`) and optional `reviewer.adapter` (defaults to `adapter`). Tickets remain harness-neutral.
- **Adapter-specific default Reviewer models:** Used when `guild.config.json` omits `reviewer.model` / `reviewer.fastModel`:
  - `agy`: `gemini-4-hydrogen-medium` / `gemini-4-hydrogen-low`
  - `claude-code`: `sonnet` / `haiku`
  - `opencode`: omit `--model` (falls back to OpenCode's own configured default model)
  - Explicit model strings in `guild.config.json` or a Ticket pass straight through to the harness CLI.
- **Harness-neutral Rails (`guild hook <event> --harness <name>`):** Separate stdin/stdout codec translation per Adapter from the shared Rail logic (`pre-tool-use`, `post-tool-use`, `post-invocation`, `stop`, and `home-rail`), defaulting `--harness` to `agy` for backwards compatibility.
- **`claude-code` Adapter (`adapters/claude-code/`):**
  - `install`: links Guildhall skills into `~/.claude/skills/` (reusing `adapters/claude-code/skills.ts`); does not touch `~/.claude/agents/`.
  - `home-hooks` / `worker-hooks`: writes git-hidden `.claude/settings.local.json` (`PreToolUse`, `PostToolUse` with direct `additionalContext`, `Stop`).
  - `worker.ts`: runs `claude -p --dangerously-skip-permissions --agents <file> --agent <role> --model <model>` inside the Box with a read-only/throwaway copy of `~/.claude/.credentials.json` + `~/.claude.json` (when present) and/or `ANTHROPIC_API_KEY` via Worker-only `allowEnv`.
- **`opencode` Adapter (`adapters/opencode/`):**
  - `install`: links Guildhall skills into `~/.config/opencode/skills/`.
  - `home-hooks` / `worker-hooks`: writes a thin git-hidden `.opencode/plugin/guildhall.ts` bridge (`tool.execute.before` -> `PreToolUse` / `home-rail`, `tool.execute.after` -> `PostToolUse` lint) and `.opencode/opencode.json` Role agent config. Completion is checked by the Runner's post-exit Gate (ADR 0007).
  - `worker.ts`: runs `opencode run --standalone --auto --archived --agent <role> [--model <model>]` inside the Box with a throwaway copy of `~/.config/opencode/` and `~/.local/share/opencode/` (when present) and standard LLM provider API keys via Worker-only `allowEnv`. Works cleanly **with or without login** (free/built-in and local models require no auth file or API key).
- **Box security & tamper alarm:** Mask `~/.config/opencode` and `~/.local/share/opencode` in `sandbox.ts`'s `USER_DIRS` for all Boxes, add Worker-only `allowEnv` to `boxedCommand()` (never passed to Gate steps), and make `fingerprint.ts` / `runner/alarm.ts` adapter-aware so non-`agy` users never require `~/.gemini/config/plugins/guildhall/`.

## Implementation Decisions

- **FACTS.md + offline tests:** Document confirmed CLI and hook shapes in `adapters/claude-code/FACTS.md` (CLI/docs-verified; live LLM runs not required on Claude Free plan) and `adapters/opencode/FACTS.md` (verified against the local `opencode` binary). Automated tests use offline stubs/fixtures so CI never calls live APIs.
- **Out of scope:** Cloud Workers for `claude-code` or `opencode` (Cloud Workers remain `agy`-only for now), per-Ticket `adapter:` overrides, and separate `guild login` flows for non-`agy` harnesses.

## Build Order

| Id | What | Who | Blocked by | Touches (main files) |
|---|---|---|---|---|
| `multi-harness-adapters.1` | Add `adapter` / `reviewer.adapter` config, adapter-specific Reviewer model defaults, and `claude-code` canonical name in `guild init` | chief | none | `guild/src/config.ts`, `guild/src/commands/init.ts`, `guild/test/cli/adapter-config.test.ts` |
| `multi-harness-adapters.2` | Adapter-aware Runner dispatch, Fingerprint/Alarm, and Box security (`sandbox.ts` OpenCode masking + Worker-only `allowEnv`) | chief | `multi-harness-adapters.1` | `guild/src/sandbox.ts`, `guild/src/fingerprint.ts`, `guild/src/runner/alarm.ts`, `guild/src/runner/index.ts`, `guild/src/runner/worker.ts`, `guild/test/runner/runner-adapter-seam.test.ts` |
| `multi-harness-adapters.3` | Harness-neutral Hook Codec seam (`guild hook --harness`) | chief | `multi-harness-adapters.1` | `guild/src/hook/codec.ts`, `guild/src/hook/index.ts`, `guild/src/hook/input.ts`, `guild/src/hook/stop.ts`, `guild/test/rails/rail-hook-codec.test.ts` |
| `multi-harness-adapters.4` | `claude-code` Adapter (Chief + Worker): `FACTS.md`, `install`/`home-hooks`/`worker-hooks`, codec, Boxed Worker launcher, offline tests | chief | `multi-harness-adapters.2`, `multi-harness-adapters.3` | `adapters/claude-code/*`, `guild/src/adapter.ts`, `guild/src/hook/codec.ts`, `guild/src/commands/home-rail.ts`, `guild/test/rails/rail-claude-code.test.ts` |
| `multi-harness-adapters.5` | `opencode` Adapter (Chief + Worker): `FACTS.md`, `install`/skills, plugin bridge, codec, Boxed Worker launcher (with & without login), offline tests | chief | `multi-harness-adapters.2`, `multi-harness-adapters.3` | `adapters/opencode/*`, `guild/src/adapter.ts`, `guild/src/hook/codec.ts`, `guild/src/commands/home-rail.ts`, `guild/test/rails/rail-opencode.test.ts` |
| `multi-harness-adapters.6` | Live E2E smoke check (`opencode` boxed run + `claude-code` CLI/hook check) and update `adapters/README.md` + `README.md` | chief | `multi-harness-adapters.4`, `multi-harness-adapters.5` | `adapters/README.md`, `README.md` |
