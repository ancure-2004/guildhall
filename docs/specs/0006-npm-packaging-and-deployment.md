---
title: npm Packaging and Deployment - separate guildhall-cli package from the Master's Home
labels: [needs-triage]
status: draft
created: 2026-12-04
---

## Problem Statement

`HOME_ROOT` is currently hardcoded to the source repo root and runs raw `.ts` on Node >= 26. Because Node disables type-stripping inside `node_modules/`, and mixing the Guildhall engine with a private Home blocks clean installation and updates, Guildhall cannot be distributed as a standard CLI package.

## Solution

Publish the Guildhall engine as an npm package (`guildhall-cli`, binary `guild`, MIT license) compiled to `dist/` targeting Node >= 22 LTS (keeping raw `.ts` for local dev and tests), while keeping the Master's **Home** as a separate personal folder managed by `guild init` and `guild sync`.

- **Platform support:** Linux (`bwrap`) and macOS (Seatbelt); Windows via WSL2 only.
- **Split `PACKAGE_ROOT` vs `HOME_ROOT`:** Resolve `HOME_ROOT` via `GUILD_HOME` -> walk up for `guild.config.json` -> `~/.config/guildhall/home`, with built-in package defaults as fallback, and update the Fingerprint alarm to hash both roots.
- **`guild init [path]` interactive wizard (+ `--yes`/flags):** Defaults to `~/guildhall` or the current empty folder; copies starter `AGENTS.md`, `ABOUT_ME.md`, `guild.config.json`, `roles/`, `playbooks/`, `skills/` (including required Chief skills `guild-tickets` and `project-onboard`), `standards/base.md`; creates `backlog/`, `cards/`, `projects/`, `state/`, `evidence/`, `ideas/`; optionally runs `git init` with a safe `.gitignore`; installs the chosen harness adapter and hooks; writes `~/.config/guildhall/home`; and prints Next Steps.
- **`guild sync [roles|playbooks|skills|standards|all]`:** Supports `--dry-run` and diff preview so user edits are never silently overwritten.
- **Release pipeline:** `.github/workflows/release.yml` on `v*` tags runs typecheck, lint, full tests, builds `dist/`, runs `npm publish`, and creates a GitHub Release.
- **Creator and contributor workflow:** Run `npm link` in the source repo to dogfood `main` immediately in a separate Home.

## Implementation Decisions

- **Compiled `dist/` for distribution, raw `.ts` for dev/tests:** Add `tsconfig.build.json` and `package.json` publishing metadata targeting Node >= 22 LTS so `guild` runs from `dist/` without relying on Node type-stripping inside `node_modules/`.
- **Out of scope:** Homebrew tap, Docker image, standalone native binaries, and migrating the creator's existing personal Home (handled separately).

## Build Order

| Id | What | Who | Touches (main files) |
|---|---|---|---|
| `npm-packaging.1` | Split `PACKAGE_ROOT` and `HOME_ROOT` resolution + update Fingerprint alarm and callers | worker | `guild/src/paths.ts`, `guild/src/fingerprint.ts` |
| `npm-packaging.2` | Add `tsconfig.build.json` / `dist/` build, Node >= 22 compatibility check, and `package.json` publishing metadata | worker | `tsconfig.build.json`, `package.json` |
| `npm-packaging.3` | Implement `guild init [path]` wizard and starter templates | worker | `guild/src/commands/init.ts`, `templates/` |
| `npm-packaging.4` | Implement `guild sync [roles|playbooks|skills|standards|all]` with `--dry-run` | worker | `guild/src/commands/sync.ts` |
| `npm-packaging.5` | Add MIT `LICENSE`, `.github/workflows/release.yml`, and `npm pack` install smoke test | chief | `LICENSE`, `.github/workflows/release.yml` |
