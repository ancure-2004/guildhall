---
title: macOS Compatibility - native Seatbelt (sandbox-exec) Box support on darwin
labels: [needs-triage]
status: draft
created: 2026-12-04
---

## Problem Statement

Guildhall's Box (`guild/src/sandbox.ts`) currently relies exclusively on Linux `bwrap` (bubblewrap) for filesystem, mount, and network isolation. Because `bwrap` is Linux-only, macOS (`darwin`) users cannot run `guild run`, `guild project check`, or boxed verification locally.

## Solution

Add native macOS `sandbox-exec` (Seatbelt) support behind the existing `guild/src/sandbox.ts` Box seam, dispatching by `process.platform` (`linux` -> `bwrap`, `darwin` -> `sandbox-exec`).

- **Deny-default SBPL profile with `-D` parameters:** Follow Sandcastle's `seatbeltProfile.ts` pattern—use `(version 1)`, `(deny default)`, and pass dynamic paths via `sandbox-exec -D PARAM=VALUE` rather than string-interpolating or escaping paths inside the profile.
- **Single Box seam:** `guild/src/sandbox.ts` remains the single entry point for `boxBinary()`, `boxMissingMessage()`, and `boxedCommand()`.
- **Throwaway `HOME` + `TMPDIR` + `mktemp` shim + `xcrun_db` on `darwin`:** Because Seatbelt has no mount/PID namespace like `bwrap --tmpfs`, prepare a throwaway `HOME` and `TMPDIR` on disk, include a `mktemp` shim if needed for macOS BSD `mktemp` compatibility, and allow read-only `xcrun_db` / developer dir access so Xcode/toolchain shims work.
- **CI coverage:** Add a `macos-latest` GitHub Actions CI job to prove `darwin` Seatbelt boxing and tests pass on real macOS runners.

## Implementation Decisions

- **`guild/src/sandbox-seatbelt.ts`:** Houses the SBPL profile builder, `-D` parameter construction, and Seatbelt command assembly, keeping `guild/src/sandbox.ts` focused on platform dispatch.
- **`boxBinary()` / `boxMissingMessage()`:** Return `"bwrap"` on `linux` and `"sandbox-exec"` on `darwin` (with platform-appropriate missing-binary messages).
- **`adapters/agy/worker.ts` throwaway `HOME` on `darwin`:** Ensure `agy` Worker runs use a throwaway `HOME` on disk on `darwin` so real `~/.gemini` and user credentials are never exposed inside Seatbelt.
- **Test hooks (`GUILD_BOX_PLATFORM`, `GUILD_SANDBOX_EXEC`):** Allow unit/CLI tests on Linux to exercise `darwin` Seatbelt command generation and missing-binary handling via `GUILD_BOX_PLATFORM=darwin` and `GUILD_SANDBOX_EXEC`.
- **Out of scope:** Windows support and `GUILD-DONE` grace timeout (tracked separately).

## Build Order

| Id | What | Who | Touches (main files) |
|---|---|---|---|
| `macos-compatibility.1` | Add `guild/src/sandbox-seatbelt.ts` and platform dispatch in `guild/src/sandbox.ts` (`boxBinary`, `boxMissingMessage`, `boxedCommand`) | worker | `guild/src/sandbox-seatbelt.ts`, `guild/src/sandbox.ts` |
| `macos-compatibility.2` | Support throwaway `HOME`, `TMPDIR`, `mktemp` shim, and `xcrun_db` on `darwin` in `adapters/agy/worker.ts` and runner steps | worker | `adapters/agy/worker.ts`, `guild/src/runner/steps.ts` |
| `macos-compatibility.3` | Add Seatbelt unit/CLI tests using `GUILD_BOX_PLATFORM` and `GUILD_SANDBOX_EXEC` | worker | `guild/test/cli/sandbox-seatbelt.test.ts` |
| `macos-compatibility.4` | Add `macos-latest` GitHub Actions CI job | chief | `.github/workflows/ci.yml` |
