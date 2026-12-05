# Guildhall

**A home for AI coding agents, where the cheapest path is the correct one.**

Guildhall is one repo you open every day to plan and run agent work across all your projects. You talk to one agent, the **Chief**. Small, headless **Workers** do the work. A script called the **Gate**, not the agent, decides whether the work is done. Every PR arrives with **Evidence** (screenshots, real command output, a trace of the flow), so you review proof instead of reading every line of code.

It is built for a solo developer on a consumer AI subscription and an ordinary laptop: quota and RAM are the hard limits, and every design choice respects them.

> **Status: built and running.** Local Workers, Cloud Workers, Gate, Reviewer, Delivery, and shared install stores are built and proven end to end. See [what is built](docs/built.md) and [the spec](docs/specs/0001-guildhall-pilot.md).

## Install

```bash
npm install -g guildhall-cli@beta
guild init
```

## Why

Agent setups usually fail in one of two ways:

- **You babysit.** You watch every session because you can't trust the output, so you never get real throughput.
- **You trust blindly.** Agents write tests that check nothing, skip verification, switch off lint, or ignore rules written in prose, and you find out in production.

Orchestrators that keep a supervisor agent awake fix the first problem by burning quota on coordination. Guildhall takes the other route: make the environment strict enough that unattended work can be trusted, and let plain scripts do the coordinating.

## How it works

```
Master + Chief plan a feature  →  small Tickets with named Seams and locked checks
        ↓
Runner (a script) starts up to N headless Workers, each in its own git copy of the Project (a clone)
        ↓
Worker codes; lint runs on every edit; a turn budget stops oversized work early
        ↓
Gate (a script) runs the project's Verifier and Seam tests itself
  • new tests must fail on the old code and pass on the new (red-on-base)
  • lint suppressions and config edits are rejected
  • one app instance verifies at a time, so a small laptop is enough
        ↓
Reviewer reads only the diff → PR opened by script with Evidence → Master merges
```

Every correction becomes a **Check**, a lint rule, type or test that makes the mistake impossible, instead of another line of prose. The environment gets stricter and cheaper over time.

## Principles

- **Trust before parallel.** Run more agents only after one agent's unattended work can be trusted.
- **Scripts own the mechanics, agents own the judgment.** Queueing, gating and reporting cost no tokens.
- **The Worker never grades its own work.** The Gate produces the Evidence.
- **Fix the environment, not the agent.** Corrections become Checks.
- **Files outlive harnesses.** Plain files and scripts, run by official harnesses (`agy`, `claude-code`, and `opencode` through thin Adapters). No custom harness, and no subscription logins in third-party tools.

## Harnesses

Guildhall supports three harness adapters:

- `agy`: `guild init --adapter agy` (default)
- `claude-code`: `guild init --adapter claude-code`
- `opencode`: `guild init --adapter opencode` (works with provider API keys or zero-login free/local models)

Configure `adapter` and optional `reviewer.adapter` in `guild.config.json`, or see [adapters/README.md](adapters/README.md) for details.

## Docs

- [GLOSSARY.md](GLOSSARY.md): the vocabulary (Master, Chief, Worker, Ticket, Seam, Gate, Evidence...)
- [docs/adr/](docs/adr/): key decisions and why they were made
- [docs/specs/0001-guildhall-pilot.md](docs/specs/0001-guildhall-pilot.md): what is being built, in what order

## Standing on the shoulders of

- [Matt Pocock](https://github.com/mattpocock/skills): the Home Repo pattern, grilling, deep-module TDD, retros
- [Lauren Tan (Poteto)](https://x.com/poteto): verification-first agent work, pstack, "course-correct the environment, not the agent"
- [firstmate](https://github.com/kunchenguid/firstmate) by Kun Chen: one place to command a crew, with scripts owning the mechanics
