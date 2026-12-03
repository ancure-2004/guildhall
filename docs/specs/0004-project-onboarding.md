---
title: Full Project Onboarding - one command and a Chief skill to bring any Project into the Home
labels: [ready-for-agent]
status: ready
created: 2026-12-03
---

## Problem Statement

Bringing a new Project into the Home today takes a handful of manual steps: cloning or initializing a repo under `projects/<name>`, creating `./setup`, `./verify`, `checks/lint.json`, `checks/servers.json`, starter `GLOSSARY.md` and `AGENTS.md`, scaffolding `.github/workflows/ci.yml`, writing the private Project Card (`cards/<name>.md`), and running `guild project check <name>` inside the Box. Missing any piece surfaces later as a Blocked Ticket or a broken Gate run.

## Solution

Project onboarding has two clean, language-agnostic layers:

1. **CLI command (`guild project init <name>`):** handles the deterministic mechanics-repo setup (from scratch, GitHub URL, existing local repo, or existing `projects/<name>`), optional scaffolds (`.github/workflows/ci.yml` via `ciProject`, `./setup`, `./verify`, `checks/lint.json`, `checks/servers.json`, `GLOSSARY.md`, `AGENTS.md`, and private `cards/<name>.md`), interactive prompts on a TTY with full CLI flags and `--yes` for non-interactive runs, and an automatic boxed `guild project check <name>` at the end.
2. **Chief Agent Skill (`skills/project-onboard/SKILL.md`):** the Master tells the Chief to onboard a Project; the Chief walks the Master through the choices, runs `guild project init <name>` with the chosen flags, inspects the actual repo (any language or framework), helps fill in real `./setup`, `./verify`, `checks/lint.json`, `checks/servers.json`, `GLOSSARY.md`, and `AGENTS.md`, prints a Next Steps checklist for optional Verifier journeys or feature maps, and runs `guild project check <name>` to prove it passes in the Box.

Each Project also records `tickets: github | local` in its Project Card so local-only repos never create GitHub Issues and cannot queue `where: cloud` Tickets.

## User Stories

1. As the Master, I want `guild project init <name>` to accept four repo sources-a brand-new empty local repo (`git init` in `projects/<name>`), an existing GitHub repo URL (cloned into `projects/<name>`), an existing local repo outside `projects/` (cloned into `projects/<name>`, preserving its `origin` remote URL if present so the original folder is untouched), or an existing repo already inside `projects/<name>`-so that any starting point works.
2. As the Master, I want `guild project init <name>` to be language-agnostic and write clean minimal templates without hardcoding Node, Python, or Rust parsers, so that any stack can be onboarded.
3. As the Master, I want `guild project init <name>` to prompt interactively when run in a terminal (TTY) and also support full CLI flags (`--from <git-url-or-local-path>`, `--ci|--no-ci`, `--verify|--no-verify`, `--docs|--no-docs`, `--tickets github|local`, `--force`, `--no-check`, `--yes`) for scripts, agents, and CLI Seam tests.
4. As the Master, I want `guild project init <name>` to skip existing files by default (never overwriting without `--force`) and leave scaffolded files uncommitted for review, so that nothing is lost or committed prematurely.
5. As the Master, I want `--ci` (default on for GitHub repos) to delegate to `ciProject` (`guild/src/project-ci.ts`) to write `.github/workflows/ci.yml`, so that CI scaffolding is not duplicated.
6. As the Master, I want `--no-verify` to write a minimal pass-through `./verify` (exiting 0 with a clear comment) instead of skipping `./verify`, so that the Gate works out of the box with zero special-case code and real checks can be enabled later.
7. As the Master, I want `--docs` (default on) to write starter `GLOSSARY.md` and `AGENTS.md` templates, and `checks/lint.json` (optional/stub) and `checks/servers.json` (`{"servers": []}`) to be scaffolded cleanly.
8. As the Master, I want `guild project init <name>` to write the private Project Card `cards/<name>.md` (holding repo remote, setup/verify summary, default Role/Playbook/Delivery, and `tickets: github | local`), and run `guild project check <name>` at the end by default (unless `--no-check` is passed).
9. As the Master, I want `tickets: github | local` enforced per Project: local-only repos default to `tickets: local` (no GitHub Issues created on `guild ticket add`), GitHub repos default to `tickets: github` (GitHub Issues created, Cloud Workers enabled) with opt-in to `tickets: local`, and queuing a `where: cloud` Ticket on a `tickets: local` Project is refused by `guild ticket add` with a clear message that Cloud Workers require `tickets: github`.
10. As the Master, I want `skills/project-onboard/SKILL.md` to guide the Chief through onboarding any Project interactively, filling in stack-specific `./setup`, `./verify`, `checks/`, and docs after inspecting the repo, printing a Next Steps checklist, and proving the result with `guild project check <name>`.

## Implementation Decisions

- **CLI surface:** `guild project init <name> [--from <git-url-or-local-path>] [--ci|--no-ci] [--verify|--no-verify] [--docs|--no-docs] [--tickets github|local] [--force] [--no-check] [--yes]`, routed through `guild/src/commands/project.ts` to a dedicated module `guild/src/project-init.ts` (registered in `eslint.config.js` as a durable-file writer).
- **CI delegation:** `--ci` calls `ciProject` in `guild/src/project-ci.ts` rather than duplicating `.github/workflows/ci.yml` generation.
- **No-verify pass-through:** `--no-verify` writes an executable `./verify` that exits 0 with a comment explaining how to enable real checks, keeping the Gate and `guild project check` uniform.
- **Project Card & `tickets:` enforcement:** `cards/<name>.md` (gitignored) stores `tickets: github | local`. `guild ticket add` reads the Project's `tickets:` setting: `local` skips GitHub Issue creation and refuses `where: cloud` Tickets in one clear line.
- **Chief Skill:** `skills/project-onboard/SKILL.md` is a Chief-only skill that orchestrates `guild project init`, repo inspection, template customization, Next Steps checklist, and `guild project check <name>`.

## Build Order

1. **Project `tickets: github | local` setting & enforcement:** add `tickets:` parsing from `cards/<name>.md` and enforce it in `guild ticket add` (skip GitHub Issues when `local`; refuse `where: cloud` when `local`).
2. **`guild project init <name>` CLI:** implement `guild/src/project-init.ts`, wire `init` into `guild/src/commands/project.ts`, register in `eslint.config.js`, and add CLI Seam tests.
3. **Chief onboarding skill:** add `skills/project-onboard/SKILL.md` and verify end-to-end onboarding on a fixture/sample Project.
