---
title: Guildhall v2.1 - Coordinator Layer, Headless Cloud Workers, Cloud Gate & Fast-Dispatch
labels: [needs-triage]
status: draft
created: 2026-12-30
---

## Problem Statement

Guildhall v1 built strong deterministic safety (local `bwrap` Box, Rails, `red-on-base`, Gate, Reviewer, `guild run --watch`), but in daily use it suffered from an upfront planning tax: before any code was written, the Master had to sit through a 20-30 minute grilling, spec, and Parent + child Ticket session. As a result, whenever fast powerwork was needed (e.g., LendLoop, launch videos, quick UI tweaks), the Master bypassed Guildhall completely and worked in a single interactive session.

At the same time, the AI coding ecosystem rapidly moved toward coordinator-driven workflows (Grok `@build` / Grok Bot, T3 Code, OpenBot, Antigravity `/swarm` and Remote Agents, `herdr-app`). Competing on orchestration UIs puts Guildhall head-to-head with well-funded full-time teams. Guildhall instead needs to own the **timeless, agent-agnostic layer underneath all of them** - portable Project Brain, 0-token mechanical verification Gate, Evidence Packs, and thin 0-token Runner plumbing - while removing the upfront ceremony tax for everyday work.

## Strategic Context & Research Synthesis

### 1. Michelin Kitchen Model (Lauren Tan / `@poteto`)
From Lauren Tan's AI Engineer CODE 2026 talk (*"All Code Is Slop (Except Mine)"*), `pstack`, Dec 14 GOTY game livestream, and Dec 28-29 Grok `@build` posts:
- **Michelin Kitchen, not "Software Factory":** Throughput comes from strict kitchen stations (mechanical repo checks), not mass-produced prose specs or line-by-line human code review.
- **Inverted Correction Pyramid ("Corrections as Code"):** Whenever an agent makes a mistake, do NOT add another paragraph to `AGENTS.md` (agents ignore prose). Turn it immediately into a deterministic lint rule, type constraint, or `./verify` check.
- **Light Prose, 3 Elemental Skills:** Durable decision-making needs only 3 elemental skills:
  1. `/design-principles` (`PRINCIPLES.md`) - durable principles used to make decisions
  2. `/project-goals` (`GOALS.md`) - how success of the project and its subsystems is measured
  3. `/empirical-research` - evaluate new asks and ideas against principles and goals, checked empirically
- **Extreme Shift Lefts:** Every Worker verifies its own work with the real app (`./verify`, Playwright/CDP, tests) *before* opening a PR.
- **1 Front Door, Flat Workers:** The human stays in the loop on direction and research through a single main Coordinator (with specialized sub-projects like a "Perf Demon"), never juggling 10 disconnected bots.

### 2. Ecosystem Positioning (No Big-Player Fight, Zero Lock-In)
- **T3 Code / OpenBot / Grok `@build` / Antigravity** compete on the **orchestration layer** (chat UIs, worktrees, mobile apps, switching models).
- **Guildhall** owns the **Trust, Verification & Evidence layer** underneath all of them:
  - Works with any agent or orchestrator (Antigravity, Grok `@build`, T3 Code, OpenBot, Claude Code, OpenCode).
  - Works anywhere - cloud-first when cloud agents are available, and 100% local (`bwrap` Box + thin Runner) on restricted office laptops or offline.
  - Every time a new, better coding tool ships, Guildhall plugs straight into it with zero rewrites.

### 3. Token & Quota Economics (~12%/day AGY Weekly Budget)
Ranked by token burn for the exact same medium task:
1. **`/teamwork` (Agent Teams):** 5x-15x burn (Critic + Challenger multi-round debates). Avoid for everyday work.
2. **`/swarm`:** 2x-5x burn (growing per-worker context + shared board chatter). Use only for tightly coupled parallel slices that must coordinate live.
3. **Thin Runner + Cloud Gate + Local Reviewer:** **1x-1.5x burn** (lowest unattended cost). The Runner script, `gh` polling, GitHub Actions Cloud Gate, and retry tracking all cost **0 LLM tokens**. Only the Worker slice (e.g. `gemini-helium-low`) and a single post-Gate Independent Reviewer call use tokens.
4. **Single Interactive Orchestrator Session:** 1x burn (best for creative/UI/exploratory work like LendLoop or launch videos).

## Canonical 5-Term Vocabulary

To keep every layer unambiguous across docs, CLI, and future OpenBot wiring:
- **Bot:** An individual agent instance (e.g., `Chief of Staff` is one Bot, `Herald Social` is another Bot).
- **Chief of Staff:** The single main Bot you talk to across your personal and open-source projects (with a completely separate **Company Job Bot** kept isolated for company security and privacy).
- **Coordinator:** The project manager for **1 specific project/repo** (owns that repo's memory, principles, goals, slicing, and Worker dispatching). Today: a persistent local `agy` session via `guild coord <project>` (later: $5 VPS or Grok `@build`).
- **Worker:** A single-task coder that executes 1 slice on 1 branch, runs `./verify`, and opens 1 PR. Today: Cloud Antigravity (`agy --remote-agent`) or thin local `bwrap` Box (`agy` / `opencode` / `claude-code`).
- **Gate:** The automatic checker that verifies every Worker's PR (0-token mechanical checks in GitHub Actions `guild-gate.yml` + local Independent Reviewer) and posts the **Evidence Pack**.

## End-to-End Architecture & Workflows

### Flow Overview
```text
Master
  |
  v
Chief of Staff (Phase 2: 1 OpenBot Bot; isolated Company Bot for job repo)
  |
  v
Project Coordinator (1 persistent local `agy` session per repo via `guild coord <project>`)
  - Reads public repo brain (`.guild/PRINCIPLES.md`, `.guild/GOALS.md`, `.guild/preferences.md`)
  - Reads private Home state (`state/projects/<project>/notes.md`, `MEMORY.md`, `topics/`)
  - Small task -> 0-sec check-in -> dispatches 1 slice
  - Big feature -> 30-sec 5-line slice plan -> Master "OK" -> dispatches parallel slices
  |
  v
Thin Runner (`guild dispatch` + `guild run --watch`, 0 tokens for plumbing)
  |
  v
Workers (parallel Cloud `agy --remote-agent` OR local `bwrap` Box)
  - Shift Left: reads `.guild/*`, writes tests, runs `./verify`, pushes PR only when green
  |
  v
GitHub PR -> Gate Step 1: Cloud Gate (`guild-gate.yml`, 0 tokens)
  - Runs `./verify`, Playwright screenshots, architecture checks, uploads `gate-report.json`
  |
  v
Thin Runner (`gh` poll every 20-30s, 0 tokens)
  - If Step 1 FAIL (exit 1) -> sends failure report to same Worker (`--resume <id>`), 0 Reviewer tokens
  - If Step 1 INFRA (exit 2) -> flags infra error, 0 retries burned
  - If Step 1 PASS -> runs Gate Step 2: Local Independent Reviewer (existing `agy` login, $0 extra API cost)
      - If `must-fix` -> posts bullet list on PR, sends directly to same Worker (`--resume <id>`)
      - If APPROVED -> posts unified Evidence Pack on PR, emits `Ready` event
  |
  v
Master reviews Evidence Pack in 30 seconds -> Merges PR
```

### Task Sizes (Matching Ceremony to Risk)
1. **Small task (1-5 files, low risk):** 0-second check-in. Coordinator dispatches 1 standalone lightweight task (`guild dispatch`).
2. **Big feature (multi-slice, known pattern):** 30-second check-in. Coordinator sends a 5-line slice plan -> Master replies "OK" -> Coordinator dispatches parallel slices (1 Cloud Worker VM or local Box per slice).
3. **Foundational / irreversible change (DB redesign, major architecture):** 5-10 minute `/empirical-research` check-in -> then Coordinator slices and Workers ship.

### All 4 Failure Paths
1. **Mechanical Gate fail (`gate-report.json` exit 1):** 0 Reviewer tokens spent. Thin Runner posts/reads the structured failure report and resumes that exact Worker (`--resume <conversation_id>`).
2. **Independent Reviewer `must-fix`:** Posted on the PR as a permanent audit trail. Thin Runner routes the bullet list directly to the same Worker (`--resume <conversation_id>`), spending 0 Coordinator tokens on routine fixes.
3. **Max 2 auto-fix retries exhausted (3 total attempts) or product ambiguity:** Worker stops immediately to protect the ~12%/day AGY quota. Thin Runner posts diagnosis on the PR and emits a `Blocked` lifecycle event.
4. **Infra / CI error (exit 2 - GitHub outage, npm timeout, runner flake):** Does NOT burn a Worker retry. Flagged explicitly as an infra error for rerun or Master notice.

## 5-Step Top-Down Build Order

### Step 0: Clean Baseline (P0 Bugs & DX Polish)
Fix the known Runner/CI bugs and small Ticket friction before changing layers:
- `rq-runner-ci-fix-bug-during-ci-fix-runs-the-9e`: Skip `red-on-base` during CI-fix runs (or compare against `origin/main`).
- `rq-runner-ci-watch-inconsistency-pollciwatc-48`: Poll failed CI when worker slots free up instead of waiting for `runPool` to completely drain.
- `rq-fix-flaky-test-in-guild-test-runner-runn-72`: Stabilize `guild/test/runner/runner-cloud.test.ts:53`.
- `rq-tasks-axi-is-not-in-path-in-the-worker-e-9a`: Ensure `tasks-axi` is on `PATH` in the Worker environment.
- `rq-replace-hardcoded-known-models-allow-lis-3a`: Replace hardcoded `KNOWN_MODELS` in `models.ts` with dynamic `agy models` lookup (cached locally with graceful fallback).
- `rq-allow-seam-tests-on-tickets-to-target-a-67`: Allow `seam-tests` to target a specific test function inside an existing file (e.g. `pytest file.py::test_name`).
- `rq-use-industry-standard-branch-names-feat-ad`: Use `feat/`, `fix/`, `docs/`, `refactor/` branch names instead of `guild/<ticket-id>`.
- `rq-allow-kind-refactor-worker-tickets-to-to-94`: Allow `kind: refactor` Worker Tickets to touch oversized files when splitting them.
- `rq-update-worker-playbooks-e-g-playbooks-fe-d0` (`home`): Update Worker playbooks to make task-wise logical commits inside PRs.

### Step 1: Layer 1 - Coordinator & Portable Repo Brain
- **Public repo brain (`.guild/`):** `guild project init` scaffolds `.guild/PRINCIPLES.md`, `.guild/GOALS.md`, and `.guild/preferences.md` (committed in the repo so Cloud Workers, contributors, and future Grok `@build` read them directly).
- **Private Home state (`state/projects/<project>/`):** Holds `notes.md`, `MEMORY.md`, and `topics/*.md` (Capture -> Dream -> Recall) so private notes never leak into public open-source repos.
- **3 Elemental Skills:** Scaffold `/design-principles`, `/project-goals`, and `/empirical-research` skills.
- **`guild coord <project> "<message>"`:** Wraps 1 persistent local `agy` session per project (conversation ID stored in Home state, visible in `agy --resume` / `agy agentview`). Implements **Checkpoint & Rotate**:
  - Reuses the same `conversation_id` during an active work block (so follow-ups like "OK, start" stay in context).
  - Auto-rotates to a fresh session on `--new`, age > 24h, or high context usage.
  - Saves a 3-line checkpoint to `notes.md` + `MEMORY.md` before rotating so the fresh session wakes up with full context and zero bloat.

### Step 2: Layer 2 - Headless Cloud Worker Adapter
- **Live smoke test:** Verify installed `agy --remote-agent --project <name> -p "<prompt>" --output-format json --resume <id> --print-timeout <dur>` behavior and record real shapes in `adapters/agy/FACTS.md`.
- **3-action `CloudAdapter` (`start`, `status`, `followup`):** Implement headless `agy --remote-agent` using `--output-format json` and `--resume <conversation_id>`, superseding brittle PTY screen-scraping.
- **Per-project default & per-task overrides:** Add default worker mode (`cloud | local`) in `state/projects/<project>.json`, overridable per task via `--mode cloud|local` and `--adapter agy|opencode|claude-code` (`rq-add-per-ticket-adapter-override-adapter-e8`).

### Step 3: Layer 3 - Cloud Gate & Local Independent Reviewer
- **GitHub Actions Cloud Gate (`.github/workflows/guild-gate.yml`):** Runs 0-token `./verify`, captures Playwright screenshots as artifacts, and emits structured `gate-report.json` (exit code `0` pass, `1` code fail, `2` infra fail, plus exact failing check/file/line/reason - designed so Phase 2 `guild retro` plugs directly in).
- **Local Independent Reviewer:** Runs ONLY after Cloud Gate mechanical checks pass (`exit 0`), using the Master's existing `agy` login ($0 extra API keys).
- **Unified PR Evidence Pack:** Posts the combined Evidence Pack comment (Mechanical GREEN + Reviewer APPROVED + Screenshots + `Merge Danger`) on the PR, or routes `must-fix` findings back to the Worker.

### Step 4: Layer 4 - Thin Runner Plumbing & Fast-Dispatch
- **Standalone Fast-Dispatch (`guild dispatch`):** First-class single-slice tasks that do NOT require a Parent Ticket or spec doc. Optional Parent + child Tickets remain supported for big/foundational work.
- **0-token `gh` Polling Loop (`guild run --watch`):** Polls open dispatched PRs every 20-30 seconds for `gate-report.json` completion.
  - Routes exit `1` or Reviewer `must-fix` directly to `--resume <conversation_id>` (max **2 auto-fix retries** / 3 total attempts).
  - Never burns a retry on exit `2` infra errors.
  - Triggers local Independent Reviewer on mechanical pass.
- **Structured Lifecycle Events (`rq-notify-the-chief-automatically-on-ticket-79`):** Emits clean JSON/NDJSON `Ready`, `Blocked`, and `Done` events so both the Project Coordinator and future OpenBot (Chief of Staff) can consume them.

## Paid Upgrade Path (Zero Rewrites)

| Stage | Budget | What Changes | What Stays Unchanged |
| :--- | :--- | :--- | :--- |
| Today | $0 extra | Local `guild coord` + Cloud `agy --remote-agent` / local `bwrap` Box + GitHub Actions Cloud Gate | `.guild/`, `guild-gate.yml`, Evidence Pack, `guild dispatch` |
| Stage 1 | $5-15/mo | Cheap Linux VPS + Tailscale (`herdr-app` mobile/SSH) for always-on Coordinator & thin Runner | Everything above |
| Stage 2 | $20-50/mo | Paid CLI adapters (`claude-code` / `opencode` API credits) via `--adapter` | Everything above |
| Stage 3 | $50-200/mo | Grok `@build` cloud Coordinator & Workers | `.guild/` repo brain, `./verify`, `guild-gate.yml`, Evidence Pack |

## Out of Scope / Deferred / Dropped
- **Dropped:** `rq-when-slack-bridge-is-connected-send-a-pr-8f` (custom Slack screenshot/video uploader). `guild bridge slack` is frozen as-is; OpenBot (Chief of Staff) will be the front door once Steps 0-4 are live.
- **Deferred until after Steps 0-4:**
  - OpenBot (Chief of Staff) wiring onto `guild coord` and lifecycle events.
  - Phase 2 `guild retro` (structured failure logs are built into `gate-report.json` in Step 3 so `guild retro` plugs in cleanly).
  - Phase 4 Parent Fuzz (`fuzz: yes`).
