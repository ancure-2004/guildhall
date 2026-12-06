---
title: L5 Hardening Blueprint (P0-P3) - Sandbox, Gate, Process, CI, and OSS Readiness
labels: [needs-triage]
status: draft
created: 2026-12-06
---

## Problem Statement

An engineering audit of `ancure-2004/guildhall` (`0.1.0-beta.2`, commit `261ab31`) identified concrete security, verification, reliability, CI, and structural gaps directly inside Guildhall's trust boundary. Fixing these issues in priority order (P0 -> P3) - scheduled **after** `watch-and-ci-fix` lands - raises Guildhall from a solo lab to a hardened, L5-grade open-source developer tool.

## Solution

Execute 6 incremental PRs/Tickets in strict priority order (ADR 0015):

### P0 - Security & Verification Gate Fixes
1. **Seatbelt ordering, symlink resolution, and live negative tests (`l5-hardening.1`):**
   - Call `resolveReal(...)` on all `HOME_FILES` and `ENGINE_HOME_DIRS` paths in `guild/src/sandbox-seatbelt.ts` (resolving parent directories for nonexistent files).
   - Reorder `buildSeatbeltProfile` strictly so `(deny ...)` rules for sensitive paths always come **after** `(allow ...)` rules (SBPL last-match-wins).
   - Update `guild/test/gate/macos-seatbelt-live.test.ts` to use `t.skip("darwin only")` on non-macOS hosts and add 4 negative live assertions (reading `HOME_FILES`, writing outside copy/`$TMPDIR`, writing to a `readOnlyBinds` mount, and symlink/`/tmp` vs `/private/tmp` escape).
2. **Strict `boxEnv` allowlist, Darwin `bind.target` parity, and `executable()` fix (`l5-hardening.2`):**
   - Refactor `boxEnv` in `guild/src/sandbox.ts` from a regex denylist to a strict allowlist (baseline OS/locale/toolchain vars + explicit `opts.allowEnv`).
   - On Darwin, throw a clear error if `b.target && b.target !== b.source` instead of silently ignoring `bind.target`.
   - Fix `executable(file)` to verify `statSync(file).isFile()` before `accessSync(file, X_OK)`.
   - *(Deliberately out of scope per ADR 0015: `allowNetwork: false` / `--unshare-net`, which breaks `localhost` Verifier tests.)*
3. **Red-on-Base Gate & Verifier queue hardening (`l5-hardening.3`):**
   - Pass `installStoreBinds` and `store?.env` into `redOnBase` in `guild/src/gate/seams.ts`.
   - Enforce the `redOnBase` exit-code contract: `0` -> `"failed"`, `1` -> `"passed"`, `null | 2 | 5 | >= 126` -> `"blocked"`.
   - Fast-fail missing `./verify` at the start of `projectSteps` (before `judgeSeams`), add a configurable `queueTimeoutMs` (default 30 min, `GUILD_QUEUE_TIMEOUT_MS`) to `enterVerifierQueue`, check `runBeforeRun(...)` return value, unify tamper detection statuses (`seamsChangedFiles` and `unchangedSince`), and use dynamic Markdown fences in `gateReport`.

### P1 - Reliability, Process Lifecycle & Git Hardening
4. **Safe `.claude/settings.local.json` merge, `git-safe.ts`, `process-group.ts`, and `git-hide.ts` (`l5-hardening.4`):**
   - Deep-merge Guildhall hooks into existing `.claude/settings.local.json` atomically in `adapters/claude-code/install.ts` (preserving user `permissions`, `env`, and unrelated hooks; failing safely on invalid JSON).
   - Surface `r.error` in `gitSync` and split `safeGitCommand` into `gitTrustedRepo(...)` vs `gitUntrustedCopy(copy, trustedGitDir, ...)` (non-optional `trustedGitDir`) in `guild/src/git-safe.ts`.
   - Eliminate 7s zombie PID stalls in `guild/src/process-group.ts` (track child exit/reap, reject/kill new children if `stopping`, add test reset helper) and add optional `timeoutMs` + surrogate-safe log slicing in `guild/src/runner/steps.ts`.
   - Normalize `\r\n` and mixed tracked/untracked directories in `adapters/git-hide.ts`.

### P2 - CI Matrix, Test Isolation & Harness Hygiene
5. **Node LTS CI matrix, isolated sharding, and harness fixes (`l5-hardening.5`):**
   - Add Node `[22, 24, 26]` quick matrix and LTS full test coverage in `.github/workflows/ci.yml`, and increase shard parallelism to cut CI wall time.
   - Evaluate whether single TypeScript 6 is clean and fast enough; drop TS 7 if clean, or document why both are pinned.
   - Fix `scripts/test-shards.sh` (remove `--test-isolation=none`, quote shell vars, validate `TEST_SHARDS >= 1`, trap INT/TERM to kill shard PIDs, print per-shard completion).
   - Update `guild/test/harness.ts`: probe `/usr/bin/sandbox-exec` in `boxCanStart()` on Darwin, and scope `makeDiff` to explicit files instead of `git add -A`.

### P3 - Structural Cleanliness & OSS Community Docs
6. **De-flatten `guild/src/`, decouple cross-adapter imports, and add OSS docs (`l5-hardening.6`):**
   - Group flat files in `guild/src/` into cohesive domain folders (`board/`, `tickets/`, `review/`, `project/`, `sandbox/`, `config/`) and update `FILE_OWNERS` / `eslint-doors.js`.
   - Extract shared throwaway-home helpers into `adapters/shared/throwaway-home.ts` and add an ESLint boundary rule blocking cross-vendor adapter imports.
   - Add `SECURITY.md` (explicit threat model), `CONTRIBUTING.md`, and GitHub issue/PR templates; delete stale merged remote branches and enable auto-delete head branches.

## Build Order

All 6 Tickets are scheduled **after** `watch-and-ci-fix` lands:

| Id | What | Priority | Blocked by |
|---|---|---|---|
| `l5-hardening.1` | macOS Seatbelt rule ordering, `resolveReal` on all paths, and 4 negative live assertions | P0 | none (after `watch-and-ci-fix`) |
| `l5-hardening.2` | Strict `boxEnv` allowlist, Darwin `bind.target` error, and `executable()` `isFile()` check | P0 | `l5-hardening.1` |
| `l5-hardening.3` | `redOnBase` exit-code contract + `installStoreBinds` parity, fast-fail `./verify`, queue timeout, tamper & fence fixes | P0 | `l5-hardening.2` |
| `l5-hardening.4` | Safe `.claude/settings.local.json` merge, `git-safe.ts`, zombie-safe `process-group.ts`, `steps.ts`, and `git-hide.ts` | P1 | `l5-hardening.3` |
| `l5-hardening.5` | Node 22/24/26 CI matrix, isolated `test-shards.sh`, `harness.ts` fixes, and TS 6/7 evaluation | P2 | `l5-hardening.4` |
| `l5-hardening.6` | De-flatten `guild/src/`, decouple cross-adapter imports, `SECURITY.md`, `CONTRIBUTING.md`, and templates | P3 | `l5-hardening.5` |
