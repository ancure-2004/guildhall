---
title: Continuous Runner - Ticket dependencies (blocked-by), Watch mode, and CI auto-fix loop
labels: [needs-triage]
status: draft
created: 2026-12-06
---

## Problem Statement

Right now `guild run` has no Ticket dependency support (`blocked-by:`), exits whenever remaining Tickets are waiting on merges, and stops watching after a PR opens. The Master has to manually queue dependent child Tickets after every merge and manually inspect/fix failing GitHub CI on open `Ready` PRs, instead of queueing an entire chain up front and only stepping in to review and merge CI-green PRs.

## Solution

Upgrade the Runner in 3 incremental slices (ADR 0014):

1. **Ticket dependencies (`blocked-by:`):**
   - Optional `blocked-by:` header field on child Tickets listing one or more Ticket IDs from the same Project.
   - Add-time validation (`guild ticket add`):
     - Refuse on `kind: parent` Tickets, self-blocking, unknown or cross-project IDs, circular dependency chains, and combining `blocked-by:` with `continues:`.
     - Downgrade missing `## Follow the pattern in` files on `origin/main` from a refusal to a warning only when `blocked-by:` has unmerged blockers (keep refusing on all other Tickets).
   - Runner (`runner/pool.ts`, `runner/index.ts`):
     - A Ticket is **Waiting** (Backlog state stays `queued`) until every blocker ID is `done` in the Backlog or `landed` in `state/outcomes.jsonl`.
     - Skip Waiting Tickets in `runPool` (log once per wait); refuse `guild run <id>` cleanly when `<id>` is Waiting.
     - Keep Waiting Tickets `queued` if a blocker becomes `Blocked` or closes without merging; surface `waiting on <ids>` (with blocker status) in `guild today` and `guild board`.

2. **Watch mode (`guild run --watch`):**
   - Add `--watch` and `--interval <sec>` CLI flags to `guild run`, plus `watch: { intervalSeconds: 60, maxCiFixes: 2 }` in `guild.config.json` (zero LLM tokens while polling).
   - Stay awake until `Ctrl-C` / `SIGTERM` (even at 0 queued Tickets and 0 open `Ready` PRs).
   - On each poll: run `landedPass()` (detect merged `Ready` PRs, mark them `Landed`, close finished Parent Tickets) -> run `runPool()` to immediately start newly unblocked Tickets on fresh `origin/main` without waiting for `main`'s post-merge CI.
   - Abortable sleep between polls so `Ctrl-C` / `SIGTERM` stops running process groups and releases `runner.json` cleanly; handle fingerprint alarm without spinning.
   - Record watching state (`watching`, `nextPollAt`, `intervalSeconds`) in `runner.json` and display it in `guild today` and `guild board`.

3. **CI watcher + auto-fix loop for `Ready` PRs:**
   - Keep all new `gh` CLI calls inside `guild/src/delivery/gh.ts` (`gh-door`): inspect PR `statusCheckRollup` / `headRefOid` / `headRefName` and fetch trimmed failing workflow logs.
   - Track per-PR state by commit SHA in `$GUILD_STATE/ci-watch.json` (`notifiedGreenSha`, `lastHandledFailSha`, `fixCount`).
   - During `--watch` (zero tokens while polling):
     - **0 CI checks configured:** notify once per commit SHA ("ready to review - no CI checks configured") and stop checking CI for that SHA.
     - **Checks pending/in-progress:** wait until all checks finish before acting.
     - **All checks green:** send one notification per commit SHA ("PR is CI-green, ready to review and merge").
     - **Any check failed:** when `fixCount < watch.maxCiFixes` (default 2), fetch trimmed failing logs for all failed jobs, check out the Ticket's existing `guild/<ticket>` branch, and run a **CI-fix** cycle inside the shared `workers` pool (full local Attempt budget -> full Gate including `red-on-base` and `./verify` -> Reviewer).
       - Pass Gate + Reviewer: push back to `guild/<ticket>` (updating the same PR, never opening a duplicate PR), increment `fixCount`, and wait for the new CI run.
       - Fail all local Attempts: Ticket becomes `Blocked` (no broken push) and notifies the Master.
       - Still failing CI after `maxCiFixes` pushes: notify once for that SHA and stop retrying.

## Build Order

| Id | What | Who | Blocked by | Touches (main files) |
|---|---|---|---|---|
| `watch-and-ci-fix.1` | Ticket dependencies (`blocked-by:`): header parsing, add-time validation + cycle check + pattern-file warning, Runner pool filtering, `today`/`board` display, Seam tests | `home-builder` | none | `guild/src/ticket.ts`, `guild/src/ticket-checks.ts`, `guild/src/commands/ticket.ts`, `guild/src/runner/pool.ts`, `guild/src/runner/index.ts`, `guild/src/today.ts`, `guild/src/board-data.ts`, `guild/test/runner/runner-blocked-by.test.ts` |
| `watch-and-ci-fix.2` | Watch mode (`guild run --watch`): CLI flags, `watch` config, zero-token poll loop with abortable sleep, `runner.json` watching state, `today`/`board` display, Seam tests | `home-builder` | `watch-and-ci-fix.1` | `guild/src/config.ts`, `guild/src/commands/run.ts`, `guild/src/runner/index.ts`, `guild/src/runner/state.ts`, `guild/src/today.ts`, `guild/src/board-data.ts`, `guild/src/board-render.ts`, `guild/test/runner/runner-watch.test.ts` |
| `watch-and-ci-fix.3` | CI watcher + auto-fix loop: `gh` CI/log helpers in `delivery/gh.ts`, `$GUILD_STATE/ci-watch.json`, green/no-CI notifications, branch-reusing CI-fix cycle through Gate + Reviewer with cap, Seam tests | `home-builder` | `watch-and-ci-fix.2` | `guild/src/delivery/gh.ts`, `guild/src/runner/ci-watch.ts`, `guild/src/runner/index.ts`, `guild/src/runner/ticket.ts`, `guild/src/runner/prepare.ts`, `guild/test/runner/runner-ci-fix.test.ts` |
