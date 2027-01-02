<div align="center">
  <img src="docs/assets/banner.png" alt="Guildhall" width="100%" />

  <h2>A home for AI coding agents, where the cheapest path is the correct one.</h2>

  <p>
    Run headless <strong>Claude Code</strong>, <strong>OpenCode</strong>, or <strong>Antigravity</strong> workers in sandboxed git clones - queued, gated, and delivered as Evidence-backed PRs by plain scripts with zero supervisor tokens.
  </p>

  <p>
    <a href="https://www.npmjs.com/package/guildhall-cli"><img src="https://img.shields.io/npm/v/guildhall-cli/beta?style=for-the-badge&label=npm%20%40beta&color=10B981" alt="npm @beta" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-3B82F6?style=for-the-badge" alt="MIT License" /></a>
    <a href="package.json"><img src="https://img.shields.io/badge/node-%3E%3D22-22C55E?style=for-the-badge" alt="Node >= 22" /></a>
    <a href="#platform--prerequisites"><img src="https://img.shields.io/badge/platforms-Linux%20%7C%20macOS%20%7C%20WSL2-64748B?style=for-the-badge" alt="Platforms" /></a>
    <a href="https://github.com/ancure-2004/guildhall/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/ancure-2004/guildhall/ci.yml?style=for-the-badge&label=CI" alt="CI" /></a>
  </p>

  <p>
    <a href="#quickstart">Quickstart</a> ·
    <a href="#why-guildhall">Why</a> ·
    <a href="#how-it-works">How It Works</a> ·
    <a href="#harness-support">Harnesses</a> ·
    <a href="#guardrails--security-model">Guardrails</a> ·
    <a href="#command-cheatsheet">Commands</a> ·
    <a href="#project-structure">Architecture</a>
  </p>
</div>

https://github.com/user-attachments/assets/97fca4c4-7019-49d4-b74f-20a87e5e22d3

---

## Why Guildhall

Most agent orchestrators keep a supervisor LLM awake to babysit workers, burning quota on coordination while still trusting agents to grade their own tests. Guildhall flips the model: plain scripts own queueing, sandboxing, gating, and PR delivery, so every token goes to planning and coding.

| Capability | What it gives you |
| --- | --- |
| **Zero supervisor tokens** | Plain scripts own queueing, sandboxing, gating, and PR delivery instead of keeping a supervisor agent awake. |
| **Independent Red-on-Base Gate** | Every Ticket's new Seam tests must fail on `main` and pass on the branch; lint suppressions and config edits are rejected. |
| **Sandboxed git clones** | Each Worker runs in its own full clone inside an OS sandbox (`bwrap` / Seatbelt) with credentials stripped from env and filesystem. |
| **Multi-harness by design** | Swap `claude-code`, `opencode`, or `agy` per Home or per Reviewer without rewriting Tickets, Roles, or Gates. |

| Dimension | Supervisor-Agent Orchestrators | Guildhall |
| --- | --- | --- |
| **Orchestration** | LLM supervisor polls and coordinates | Deterministic scripts (`0` tokens) |
| **Verification** | Worker runs and grades its own tests | Independent Gate checks red-on-base Seams + `./verify` |
| **Diff Hygiene** | Manual cleanup after agent edits | Read-only Reviewer + lint/config tamper rejection |
| **Hardware** | Heavy cloud runners or high-RAM rigs | Runs on an 8 GB laptop + consumer AI subscription |

---

## Quickstart

**Linux, macOS, WSL2:**

```bash
npm install -g guildhall-cli@beta
guild init --adapter claude-code                  # or opencode / agy
guild project init my-app --from <path-or-url>    # auto-scaffolds setup, verify, card
# Open claude / opencode / agy in ~/guildhall and say:
#   "Plan a ticket for my-app: <what you want built>"
# (the guild-tickets skill writes and queues the ticket for you)
guild run
```

> **Early Beta (`@beta`):** Local Workers, Cloud Workers, Gate, Reviewer, Delivery, and shared install stores are built and running end to end. If you hit an edge case or have feedback, please open an issue at [github.com/ancure-2004/guildhall/issues](https://github.com/ancure-2004/guildhall/issues).

> **Prerequisites:** On Linux / WSL2, install `bubblewrap` (`sudo apt install bubblewrap`). `gh` CLI is optional and only needed if you want automated GitHub Issues and PR delivery (local-only projects work without it).

---

## How It Works

<p align="center">
  <img src="docs/assets/workflow.svg" alt="Guildhall architecture workflow" width="100%" />
</p>

### Gate & Delivery Loop

<p align="center">
  <img src="docs/assets/gate-loop.svg" alt="Gate &amp; Delivery Loop" width="100%" />
</p>

### Core Concepts

| Concept | Role |
| --- | --- |
| **You & Planner** | You and your planning agent break asks into small vertical-slice Tickets. |
| **Ticket & Seam** | A scoped unit of work with named tests that prove the change fails on `main` and passes on the branch. |
| **Worker & Sandbox** | A headless agent running inside a sandboxed git clone (`bwrap` / Seatbelt) with Hooks enforcing a hard turn budget. |
| **Gate & Evidence** | A deterministic script that verifies red-on-base Seams, runs `./verify`, and captures proof. |
| **Reviewer & PR** | A read-only diff review followed by an automated PR with Evidence; only the Master merges. |

<details>
<summary>See an example Ticket and the Evidence-backed PR it produces</summary>

```markdown
---
project: herald
role: builder
playbook: feature
door: two-way
red-on-base: yes
seam-tests:
  - node --test test/cache-expiry.test.ts
---
# H-42: Expire stale session cache entries

## Acceptance criteria
- [ ] Entries older than TTL are evicted on read.
- [ ] `test/cache-expiry.test.ts` fails on `main` and passes on the branch.
```

When `guild run` finishes, it opens a PR containing:
- `## Summary`: concise diff/flow overview
- `## Verification`: red-on-base Seam output + `./verify` exit status (and before/after screenshots for `visual: yes` Tickets)
- `## Merge Danger & Undo`: `two-way` door and blast radius

</details>

---

## Harness Support

| Harness | Init command | Auth / Notes |
| --- | --- | --- |
| `claude-code` | `guild init --adapter claude-code` | Default; official Claude Code CLI |
| `opencode` | `guild init --adapter opencode` | Provider API keys or zero-login free/local models |
| `agy` | `guild init --adapter agy` | Antigravity CLI |

Configure `adapter` and optional `reviewer.adapter` in `guild.config.json`, or see [adapters/README.md](adapters/README.md).

---

## Guardrails & Security Model

- **OS Box (`bwrap` / Seatbelt):** Every Worker and Gate step runs inside a sandbox that hides `~/.ssh`, `~/.gnupg`, cloud/CLI credentials, and strips `TOKEN`, `SECRET`, `PASSWORD`, and `API_KEY` env vars.
- **Isolated git clones:** Each Ticket gets its own full clone (`--no-hardlinks`) with `origin` removed; the Runner never runs git in a Worker-writable copy after boxed code touches it.
- **Read-only Reviewer + hard turn budgets:** Workers stop at `turns.stop`; the Reviewer runs read-only with shell commands denied by the Rail.
- **Lint/config tamper rejection + human-only merge:** Inline lint disables and config edits are rejected by the Gate, and the Runner never merges PRs.

---

## Platform & Prerequisites

- **Linux:** `bwrap` (`sudo apt install bubblewrap`)
- **macOS:** Seatbelt (`sandbox-exec`, built in)
- **Windows:** WSL2 (Ubuntu/Debian with `bwrap`)
- **Runtime & Tools:** Node `>= 22`, `git`, and `gh` (optional for local-only projects)

---

## Project Structure

```text
guild/src/   # Core CLI, organized by domain:
             #   board/, tickets/, review/, project/, sandbox/, config/,
             #   commands/, delivery/, gate/, hook/, runner/, and cli.ts
adapters/    # Thin harness adapters (agy/, claude-code/, opencode/) + shared/
roles/       # Worker and Reviewer role definitions and file-scope rules
playbooks/   # Step-by-step execution playbooks (feature, bug-fix, review)
skills/      # Reusable agent skills (tickets, onboarding, TDD, verification)
standards/   # Base engineering standards applied across Projects
checks/      # Repo-level lint and structural guard tests
docs/adr/    # Architecture Decision Records
SECURITY.md  # Threat model (Box filesystem/env isolation & network scope)
CONTRIBUTING.md
```

---

## Command Cheatsheet

| Command | What it does |
| --- | --- |
| `guild init` | Scaffold a new Guildhall Home (`~/guildhall`) |
| `guild project init` | Onboard a Project into the Home |
| `guild project check <name>` | Prove a Project's `./setup` and `./verify` in a clean clone |
| `guild request add "<text>"` | Capture an ask in the Backlog |
| `guild ticket add <file>` | Validate a Ticket and queue it (opens GitHub Issue if configured) |
| `guild run` | Run queued Tickets through Workers, Gate, Reviewer, and PR delivery |
| `guild today` | Show active Requests, Tickets, Ready PRs, and disk usage |
| `guild board` / `guild peek <id>` | Watch live Runner TUI or stream a Worker's log |

---

## What Is Built

```text
  Request ──▶ Ticket ──▶ Worker (Box + Rails) ──▶ Gate (neutral repo) ──▶ Reviewer ──▶ PR
                │                │                       │                    │
                └─ guild ticket  └─ turn budget &        └─ typecheck, lint,  └─ must-fix loop
                   add              hard-stop grace         ./verify, red-       & PR summary
                                                            on-base check
```

### Backlog & Planning
- **Requests & Tickets (`guild request`, `guild ticket`)**: Capture verbatim Requests, validate Tickets (touches, `blocked-by`, `continues`, pattern files, line-count limits), and open/sync GitHub Issues.
- **Parent Auto-Close & Close (`guild today`, `guild ticket close`)**: Automatically close Parent Tickets and their GitHub Issues when all child Tickets land; close Blocked/held Tickets and clean up their copies.
- **Project Onboarding (`guild project init`, `guild project check`)**: Scaffold `setup`, `verify`, `checks/lint.json`, `checks/servers.json`, `AGENTS.md`, `GLOSSARY.md`, and CI workflows, and verify Projects in a clean clone.

### Runner & Workers
- **Runner (`guild run`)**: Execute queued Tickets in isolated copies with dependency ordering (`blocked-by`), `--watch` mode, and `SIGTERM`/`SIGINT` process-group cleanup.
- **Turn Budget & Hard Stop**: Enforce per-Ticket turn limits with a warning before the hard stop and a grace period before killing runaway Workers.
- **Retries & Red-on-Base**: Retry failed Attempts with Gate reports, and verify red-on-base Tickets fail on the base commit before running the Worker.

### Sandboxing & Rails
```text
  ┌─ Host (Master's Home, ~/.ssh, ~/.gnupg, ~/.aws, main Project) ─────────┐
  │                                                                        │
  │  ┌─ Box (bwrap on Linux / sandbox-exec on macOS) ───────────────────┐  │
  │  │  • Writable: Ticket copy, throwaway HOME/cache, /tmp             │  │
  │  │  • Allowlist: GUILD_* badges & explicit Worker API keys only     │  │
  │  │  • Rails: guild hook (Worker) & guild home-rail (Chief)          │  │
  │  └──────────────────────────────────────────────────────────────────┘  │
  └────────────────────────────────────────────────────────────────────────┘
```
- **OS Sandboxing (`bwrap` / `sandbox-exec`)**: Isolate Workers and Gate steps in a Linux bubblewrap namespace or macOS Seatbelt profile with throwaway `HOME` and npm caches.
- **Tool Rails (`guild hook`, `guild home-rail`)**: Enforce workspace/Backlog boundaries on edit and shell tool calls for both Workers and the Chief.
- **Privacy Check (`guild privacy-check`)**: Scan staged files, Ticket titles/bodies, Reviewer findings, and screenshots for private words before committing or posting to GitHub.

### Gate & Verification
- **Neutral-Repo Gate**: Apply the Worker's diff onto a clean neutral repo and run `typecheck`, `lint`, and `./verify` without `.gitignore` leakage.
- **Visual Evidence**: Capture Playwright/journeys screenshots and upload them to the configured Evidence repo via `gh api` (never committed to the Project repo).

### Reviewer & PR Delivery
- **Read-Only Reviewer**: Run a read-only Reviewer against the diff and Gate report, looping `must-fix.md` rounds back to the Builder when needed.
- **PR Delivery**: Push the branch, open the PR with summary and Evidence links, and mark landed Tickets on `guild run` / `guild today`.

### Harnesses & Cloud Workers
- **Multi-Harness Adapters (`adapters/`)**: Support `agy`, `claude-code`, and `opencode` Workers and installer hooks.
- **Cloud Workers (`agy`)**: Run remote Cloud Workers with idle/completion detection (`GUILD-DONE`), loop detection, and `screen.txt` / `cloud-done.json` capture.

### Shared Install Stores & Diagnostics
- **Home Init & Sync (`guild init`, `guild sync`, `guild adapter`)**: Initialize a Home repo, sync starter roles/playbooks/skills/standards, and install adapter plugins/hooks/skills.
- **Config & Stats (`guild config`, `guild stats`)**: Inspect resolved adapter/model defaults and local/cloud Landed vs. Blocked statistics.

### CLI & Live TUI
- **Today, Board & Peek (`guild today`, `guild board`, `guild peek`)**: View active Requests, Tickets, Ready PRs, disk usage, live Runner TUI (`--once` or interactive), and stream Worker logs.

See [docs/built.md](docs/built.md) for the running log of what is built and proven, [docs/adr/](docs/adr/) for architecture decisions, and [GLOSSARY.md](GLOSSARY.md) for domain vocabulary.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup instructions and [SECURITY.md](SECURITY.md) for security reporting:

- **Standards & Architecture:** Read [CODING_STANDARDS.md](CODING_STANDARDS.md), [GLOSSARY.md](GLOSSARY.md), and [docs/adr/](docs/adr/) before making changes.
- **Local Verification:** Keep `npm run typecheck`, `npm run lint`, and `npm run test:quick` green (run `npm run test:full` for `runner/`, `gate/`, `sandbox/`, or `adapters/` changes).
- **Issues & Security:** File bugs and feature requests at [github.com/ancure-2004/guildhall/issues](https://github.com/ancure-2004/guildhall/issues), and report vulnerabilities privately via GitHub Security Advisories (see [SECURITY.md](SECURITY.md)).

## License

Guildhall is open-source software licensed under the MIT License - see [LICENSE](LICENSE).
