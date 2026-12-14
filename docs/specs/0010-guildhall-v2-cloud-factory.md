---
title: Guildhall v2 - Cloud Factory, Slack Bridge, Weekly Retro, and Parent Fuzz
labels: [needs-triage]
status: draft
created: 2026-12-10
---

## Problem Statement

Guildhall v1 already provides boxed local Workers, `red-on-base` Gate checks, `blocked-by:` Ticket dependencies, and `guild run --watch`. However, four outer-loop bottlenecks still require manual terminal attention: (1) filing Requests and merging safe `two-way` PRs cannot be done from Slack, (2) recurring Reviewer `must-fix` patterns, CI failures, and `Blocked` Tickets are not systematically promoted into mechanical **Check**s, (3) parallel Workers bottleneck on the laptop's serial Verifier queue, and (4) multi-Ticket **Parent Ticket** features have no automated end-to-end exploratory browser QA after landing on `main`.

## Solution

Deliver Guildhall v2 across a steady 4-phase build order (ADRs 0016-0018), paired with a Weekly -> Daily planning cadence:

1. **Phase 1 - Slack Bridge (`guild bridge slack`) + Weekly/Daily Cadence Support**: Zero-token Slack Socket Mode bridge beside `guild run --watch` for Request intake, `Ready` PR 1-tap `two-way` Merge/Hold, `Blocked` 1-line diagnoses, and daily `guild today` digests.
2. **Phase 2 - Structured Failure Logs + Full-Signal Weekly Retro (`guild retro`)**: Inspect Reviewer `must-fix` patterns, CI failures, `Blocked` Tickets (root cause + resolution), Worker `Found problem`s, stale PRs, and lint allowlist drift to propose Inverse-Pyramid **Check** Tickets (finalizing exact log schema after analyzing `retro` and `pstack` gardening skills).
3. **Phase 3 - Cloud Gate (`guild-gate.yml` + `gate-report.json`) + Vendor-Neutral Cloud Adapter v2**: Free parallel GitHub Actions **Cloud Gate** with Attempt-2 handoff, plus a 3-action **Cloud Adapter** (`start`, `status`, `followup`) for Cursor Cloud, Claude Cloud, Codex Cloud, and future headless `agy --print` (marking `agy` PTY experimental).
4. **Phase 4 - Parent Fuzz (`fuzz: yes`)**: Capped Playwright exploratory walk triggered when the last child Ticket of an opted-in **Parent Ticket** lands on `main`, producing a **Draft Fix Ticket** with visual Evidence and 1-tap Slack `[Approve & Run]` on bugs.

## Weekly -> Daily Planning Cadence

- **Weekly**: One deep grilling session captures the week's work as Requests and Specs, avoiding stale upfront Tickets.
- **Daily**: Each morning takes 10-15 minutes to turn today's Requests into fresh vertical-slice Tickets against current `main`.

## User Stories

### Phase 1: Slack Bridge & Weekly/Daily Cadence
1. As the Master, I want to post a message in a configured Slack inbox channel and have `guild request add` save it to the Backlog, so that I can capture Requests from anywhere without opening a terminal.
2. As the Master, I want `Ready` PRs posted to Slack with Evidence, Merge Danger, and 1-tap `[Merge PR]` / `[Hold]` buttons for `two-way` Doors, so that I can ship safe changes from my phone while keeping `one-way` Doors on GitHub review.
3. As the Master, I want `Blocked` Tickets posted to Slack with a 1-line diagnosis and a daily `guild today` digest, so that I never miss a stalled Ticket.

### Phase 2: Structured Failure Logs & Weekly Retro
4. As the Master, I want `guild retro` to synthesize Reviewer `must-fix` patterns, past CI failures, `Blocked` Ticket resolutions, and Worker `Found problem`s, so that recurring friction is surfaced automatically.
5. As the Master, I want `guild retro` to propose **Check** Tickets that promote soft prose rules up the Inverse Pyramid (codebase structure -> types -> lint/Checks -> tests), so that known mistakes become impossible to land.

### Phase 3: Cloud Gate & Cloud Adapter v2
6. As the Master, I want `guild-gate.yml` to run `guild gate` in parallel on `guild/*` branches and emit `gate-report.json`, so that my laptop's serial Verifier queue is no longer a bottleneck.
7. As the Runner, I want to read `gate-report.json` and dispatch Attempt 2 (up to max 3 attempts) when a **Cloud Gate** run fails, so that retries work seamlessly without local Verifier locks.
8. As the Master, I want a vendor-neutral 3-action **Cloud Adapter** (`start`, `status`, `followup`) for official structured cloud agents, so that Guildhall avoids vendor lock-in and brittle PTY scraping.
9. As the Master, I want an optional `adapter:` header (`agy | opencode | claude-code`) on a **Ticket** (falling back to `guild.config.json` `adapter`), so that a single `guild run` pool can run mixed local **Workers** in parallel (e.g. one `agy` Worker and one `opencode` Worker) for open-source users.

### Phase 4: Parent Fuzz
9. As the Master, I want to opt a **Parent Ticket** into exploratory browser QA (`fuzz: yes`), so that when its last child Ticket lands on `main`, a capped Playwright walk tests the full end-to-end feature.
10. As the Master, I want **Parent Fuzz** to auto-close the **Parent Ticket** on a clean pass, or create a **Draft Fix Ticket** with screenshot/recording Evidence and a 1-tap Slack `[Approve & Run]` button on a bug, so that regressions are caught without another grilling session.

## 4-Phase Build Order

| Phase | Scope | Key Artifacts | Spec / ADR |
|---|---|---|---|
| Phase 1 | Slack Bridge + Weekly/Daily cadence | `guild bridge slack`, Socket Mode handler, `two-way` Merge/Hold actions | ADR 0017 |
| Phase 2 | Structured failure logs + Weekly Retro | `guild retro`, failure signal aggregation, **Check** Ticket proposals | ADR 0018 |
| Phase 3 | Cloud Gate + Cloud Adapter v2 | `guild-gate.yml`, `gate-report.json` handoff, 3-action `CloudAdapter` | ADR 0016 |
| Phase 4 | Parent Fuzz | `fuzz: yes` hook on last child `Landed`, Playwright walk, **Draft Fix Ticket** | ADR 0018 |

## Implementation Decisions

- **Slack Bridge (ADR 0017)**: Runs as a zero-token, zero-new-dependency Socket Mode process (`guild bridge slack`, using Node 22 built-in `WebSocket` + `fetch`) beside `guild run --watch` (no ngrok or public server).
  - **Config & Secrets**: Secrets and private workspace IDs live in environment variables only (`SLACK_BOT_TOKEN`, `SLACK_APP_TOKEN`, `SLACK_CHANNEL_ID`, `SLACK_ALLOWED_USERS`, optional `SLACK_INBOX_CHANNEL_ID`, optional `SLACK_API_BASE` for tests) so committed `guild.config.json` stays free of private details. Non-secret behavior lives under optional `slack` in `guild.config.json` (`pollSeconds`, default `10`; `digestTime`, `"HH:MM"` default `"09:00"` or `"off"` to disable scheduled digests when running on a laptop).
  - **Channel & Inbound Routing**: Single channel by default (`SLACK_CHANNEL_ID`, with optional separate `SLACK_INBOX_CHANNEL_ID`). Top-level messages from `SLACK_ALLOWED_USERS` become Requests (`<project>: <text>` routes to that registered Project; otherwise defaults to `home`) and get an in-thread confirmation with the saved `rq-...` ID. Exact message `today` replies with `guild today` output on demand. Bot messages and thread replies are ignored.
  - **Outbound Alerts & Persistence**: Polls Backlog/Tickets on `slack.pollSeconds` and persists notified Ticket states and last digest date in `state/slack-bridge.json` (owned by `guild/src/bridge/slack-state.ts` in `FILE_OWNERS`) so restarts never double-post. `Ready` PRs include Evidence summary, Merge Danger, and PR link (`two-way` Doors include `[Merge PR]` and `[Hold]` buttons; `one-way` Doors stay GitHub-only). `Blocked` Tickets post a 1-line diagnosis.
  - **Interactive Actions**: Both `[Merge PR]` and `[Hold]` enforce `SLACK_ALLOWED_USERS`. `[Merge PR]` re-verifies `two-way` Door status from the Ticket before calling `ghPrMerge` (`gh pr merge <url> --squash --delete-branch` via `guild/src/delivery/gh.ts`) and updates the Slack card to `Merged` (on failure, replies in-thread with the error and keeps the buttons). `[Hold]` leaves the PR open for GitHub review and updates the card to `Held for GitHub review`.
  - **Deferred from Phase 1**: Timed auto-merge stays locked until `guild stats` proves <5% revert rate. Uploading PR screenshots and screen recordings directly into Slack stays in follow-up Request `rq-when-slack-bridge-is-connected-send-a-pr-8f`.
- **Weekly Retro (ADR 0018)**: `guild retro` aggregates the 4 structured failure signals plus stale PRs and lint allowlist drift. Exact structured log depth and schema will be finalized in Phase 2 Ticket planning after analyzing existing `retro` and `pstack` gardening skills.
- **Cloud Gate & Cloud Adapter v2 (ADR 0016)**: `guild-gate.yml` runs the exact same anti-gaming Gate (`red-on-base`, lint/config tamper rejection, `./verify`, Evidence upload) in parallel on `guild/*` branches and uploads `gate-report.json`. `agy --remote-agent` PTY screen-scraping is marked experimental; Local Workers + **Cloud Gate** is the near-term default, with **Cloud Adapter** v2 (`start`, `status`, `followup`) ready for Cursor Cloud, Claude Cloud, Codex Cloud, and future headless `agy --print`.
- **Per-Ticket Adapter Override**: Resolve the adapter per **Ticket** (the **Ticket** `adapter:` header overrides `config.adapter`), write/hide that **Ticket**'s adapter hooks per copy, and validate `opencode` **Worker** reliability first before slicing.
- **Parent Fuzz (ADR 0018)**: Triggers only on `Landed` of the last child Ticket when `fuzz: yes` is set on the **Parent Ticket**. Bounded by a strict step/time cap; outputs either Parent auto-close or a **Draft Fix Ticket** with visual Evidence.

## Testing Decisions

- **Phase 1**: Test Slack Socket Mode event routing (inbound `guild request add`, outbound `Ready`/`Blocked` formatting, `two-way` vs `one-way` merge guard) at the bridge command/handler Seam with mocked Slack client payloads.
- **Phase 2**: Test `guild retro` signal aggregation and **Check** Ticket proposal generation against fixture outcome/failure logs.
- **Phase 3**: Test `gate-report.json` parsing and Attempt-2 dispatch in the Runner Seam, contract-test the 3-action `CloudAdapter` interface with a fake adapter, and test mixed-adapter pool dispatch in the **Runner** Seam (one **Ticket** overriding `adapter: opencode` while another inherits the default, verifying per-copy hooks and adapter invocation).
- **Phase 4**: Test **Parent Fuzz** trigger conditions (last child `Landed` + `fuzz: yes`), clean-pass auto-close, and bug-found **Draft Fix Ticket** creation with mocked Playwright runner results.

## Out of Scope / Deferred

- **Domain Chief** detailed architecture (term added to `GLOSSARY.md`; dedicated deep-dive deferred to a later phase).
- Blind auto-merge without `guild stats` proof (<5% revert rate).
- Self-hosted ephemeral container clusters.
- Linear / Notion two-way sync.
