<p align="center">
  <img src="docs/assets/banner.png" alt="Guildhall banner" width="100%" />
</p>

# Guildhall

**A home for AI coding agents, where the cheapest path is the correct one.**

[![npm beta](https://img.shields.io/npm/v/guildhall-cli/beta?label=npm%20%40beta)](https://www.npmjs.com/package/guildhall-cli)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22-brightgreen.svg)](package.json)
[![Platforms](https://img.shields.io/badge/platforms-Linux%20%7C%20macOS%20%7C%20WSL2-lightgrey.svg)](#platform--prerequisites)
[![CI](https://github.com/ancure-2004/guildhall/actions/workflows/ci.yml/badge.svg)](https://github.com/ancure-2004/guildhall/actions/workflows/ci.yml)

<!-- TODO: Paste 60-second demo GIF or Evidence-backed PR screenshot here -->

> [!NOTE]
> **Early Beta (`@beta`):** Local Workers, Cloud Workers, Gate, Reviewer, Delivery, and shared install stores are built and running end to end. If you hit an edge case or have feedback, please open an issue at [github.com/ancure-2004/guildhall/issues](https://github.com/ancure-2004/guildhall/issues).

## Why

- **Zero supervisor tokens:** Plain scripts own queueing, sandboxing, gating, and PR delivery instead of keeping a supervisor agent awake.
- **Deterministic Gate + red-on-base Seam verification:** Every Ticket's new tests must fail on `main` and pass on the branch; lint suppressions and config edits are rejected automatically.
- **Runs on an 8 GB laptop / consumer AI subscription:** One app instance verifies at a time, and Workers run in lightweight isolated clones with strict turn budgets.

## 60-Second Quickstart

```bash
npm install -g guildhall-cli@beta
guild init
guild project init
guild run
```

## Harness Support

| Harness | Init command | Auth / Notes |
| --- | --- | --- |
| `claude-code` | `guild init --adapter claude-code` | Official Claude Code CLI |
| `opencode` | `guild init --adapter opencode` | Provider API keys or zero-login free/local models |
| `agy` | `guild init --adapter agy` | Default; Antigravity CLI |

Configure `adapter` and optional `reviewer.adapter` in `guild.config.json`, or see [adapters/README.md](adapters/README.md).

## How It Works

```text
Master + Chief plan a feature  ->  small Tickets with named Seams and locked checks
        |
Runner (a script) starts up to N headless Workers, each in its own git copy of the Project
        |
Worker codes; lint runs on every edit; a turn budget stops oversized work early
        |
Gate (a script) runs the project's Verifier and Seam tests itself
  * new tests must fail on the old code and pass on the new (red-on-base)
  * lint suppressions and config edits are rejected
  * one app instance verifies at a time, so a small laptop is enough
        |
Reviewer reads only the diff -> PR opened by script with Evidence -> Master merges
```

| Concept | Role |
| --- | --- |
| **Master & Chief** | You and your planning agent break asks into small vertical-slice Tickets |
| **Ticket & Seam** | A scoped unit of work with named tests that prove the change |
| **Worker & Box** | A headless agent running inside a sandboxed git clone (`bwrap` / Seatbelt) |
| **Gate & Evidence** | A deterministic script that verifies red-on-base and captures proof |
| **Reviewer & PR** | A read-only diff review followed by an automated PR with Evidence |

## Platform & Prerequisites

- **Linux:** `bwrap` (bubblewrap) for Worker sandboxing
- **macOS:** Seatbelt (`sandbox-exec`)
- **Windows:** WSL2 (Ubuntu/Debian with `bwrap`)
- **Runtime & Tools:** Node >= 22, `git`, and `gh` (optional for local-only projects)

## Project Structure & Architecture

```text
guild/       # Core CLI, Runner, Gate, Reviewer, Delivery, and Rails
adapters/    # Thin harness adapters (agy, claude-code, opencode)
roles/       # Worker and Reviewer role definitions and file-scope rules
playbooks/   # Step-by-step execution playbooks (feature, bug-fix, review)
skills/      # Reusable agent skills (tickets, onboarding, TDD, verification)
standards/   # Base engineering standards applied across Projects
checks/      # Repo-level lint and structural guard tests
docs/adr/    # Architecture Decision Records
```

## Command Cheatsheet

| Command | What it does |
| --- | --- |
| `guild init` | Scaffold a new Guildhall Home (`~/guild-work`) |
| `guild project init` | Onboard a Project into the Home |
| `guild project check <name>` | Prove a Project's `./setup` and `./verify` in a clean clone |
| `guild request add "<text>"` | Capture an ask in the Backlog |
| `guild ticket add <file>` | Validate a Ticket and queue it (opens GitHub Issue if configured) |
| `guild run` | Run queued Tickets through Workers, Gate, Reviewer, and PR delivery |
| `guild today` | Show active Requests, Tickets, Ready PRs, and disk usage |
| `guild board` / `guild peek <id>` | Watch live Runner status or stream a Worker's log |

## Docs

- [docs/adr/](docs/adr/): key architecture decisions and why they were made
- [docs/built.md](docs/built.md): running log of what is built and proven
- [GLOSSARY.md](GLOSSARY.md): domain vocabulary (Master, Chief, Worker, Ticket, Seam, Gate, Evidence)
- [adapters/README.md](adapters/README.md): configuring `agy`, `claude-code`, and `opencode`

## Standing on the shoulders of

- [Matt Pocock](https://github.com/mattpocock/skills): the Home Repo pattern, grilling, deep-module TDD, retros
- [Lauren Tan (Poteto)](https://x.com/poteto): verification-first agent work, pstack, "course-correct the environment, not the agent"
- [firstmate](https://github.com/kunchenguid/firstmate) by Kun Chen: one place to command a crew, with scripts owning the mechanics
