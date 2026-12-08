# Contributing to Guildhall

Thank you for contributing!

## Prerequisites

- Node.js `>= 22` for the compiled CLI (`>= 22.18` to run `.ts` tests directly; CI tests on Node 22 and 26)
- `git`
- `bwrap` (bubblewrap) on Linux for full sandboxed Gate/Runner tests

## Getting Started

```bash
npm ci
npm run typecheck
npm run lint
npm run test:quick
```

## Project Layout

- `guild/src/` - Core CLI, organized by domain (`board/`, `tickets/`, `review/`, `project/`, `sandbox/`, `config/`, `commands/`, `delivery/`, `gate/`, `hook/`, `runner/`).
- `adapters/` - Vendor-isolated agent adapters (`agy/`, `claude-code/`, `opencode/`) and shared helpers (`shared/`). Adapters may not import from other vendor adapters.
- `guild/test/` - Integration and unit tests, driven through `guild/test/harness.ts`.
- `checks/` - ESLint rule tests and repo-level checks.

## Coding Standards

- Read `CODING_STANDARDS.md` and `GLOSSARY.md` before making changes.
- Keep `npm run typecheck`, `npm run lint`, and `npm run test:quick` green.
- Run `npm run test:full` before opening a PR that touches `runner/`, `gate/`, `sandbox/`, or `adapters/`.
- Make one logical commit per task without co-author trailers.
