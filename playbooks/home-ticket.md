# Playbook: home-ticket

Building the Home itself (Guildhall's `guild` command, its Adapters, and their tests) in a copy of Guildhall. Review standards: `CODING_STANDARDS.md` and `standards/base.md`.
Steps marked **Enforced** are checked by the Gate or a Rail; skipping them fails the Ticket.

1. Read the Ticket's Copy-from file first, then `AGENTS.md`, `GLOSSARY.md`, and the part of `guild/README.md` the Ticket touches. Use the Home's words exactly.
2. Work test-first at the guild Seam: one failing test for observable behaviour, minimal code to pass, refactor while green, commit, then the next. Commit at once on a turn warning.
3. Put tests in `guild/test/<domain>/` (`cli`, `cloud`, `rails`, `gate`, `delivery`, `runner`) through `../harness.ts` (`runner-setup.ts`, `fixtures/`), never importing `guild/src` or `adapters/` (lint refuses it). Name new files `runner-*` or `rail-*` only when they run the Runner or a Rail for real.
4. Run single test files, `npm run typecheck`, and `npx eslint <changed-files>` before finishing. Never run the full suite (`npm test`): the Gate runs `./verify`, and the full suite runs before every push.
5. Prefer deep modules with narrow interfaces; keep every source and test file under 450 lines (excluding blanks and comments). A durable file stays with its single owner (`eslint.config.js`, ADR 0006).
6. Never run real `agy` or `gh`, never push, and never touch `~/.gemini`, `state/`, or `projects/` outside your copy. Tests use the stub Adapter and stub `gh`.
7. **Enforced (Rail):** edits stay inside `home-builder.json`; Roles, Playbooks, lint config, hooks, Checks, ADRs, settings, safety modules, and `./verify` are never yours.
8. **Enforced (Gate):** each new Seam test fails on the base commit and passes on your branch; no lint suppressions.
9. Keep the diff to the acceptance criteria. Update `guild/README.md` in the same diff if behaviour changed; list any `AGENTS.md` update under FOUND for the Chief.

**Final message:** what you built and why this shape, a **PR summary** section (diff sketch, call tree, file tree, or pseudocode), and a **FOUND (not fixed)** section (`- ` lines, or `- none`). Name files from the repo root (`guild/src/x.ts`), never `file://` links or absolute paths.
