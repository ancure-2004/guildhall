# Playbook: home-ticket

Building the Home itself (Guildhall's `guild` command, its Adapters and their tests) in a copy of Guildhall. How the Home is built: `docs/adr/0009-*.md`; review standards: `CODING_STANDARDS.md` and `standards/base.md`.

Steps marked **Enforced** are checked by the Gate or a Rail, so skipping them fails the Ticket. The rest are guidance.

1. Read the Ticket's Copy-from file first, then `AGENTS.md`, `GLOSSARY.md` and the part of `guild/README.md` the Ticket touches. Use the Home's words exactly.
2. Test first at the Ticket's Seam: one failing test, the smallest code that passes it, commit, then the next. Commit at once when the turn warning appears: work left uncommitted cannot be delivered. Tests live in `guild/test/<domain>/` (`cli`, `cloud`, `rails`, `gate`, `delivery`, `runner`) and go through `../harness.ts` (`runner-setup.ts`, `fixtures/`), never importing `guild/src` or `adapters/` (lint refuses it).
3. Name a new test file for its set: `runner-*` or `rail-*` when it runs the Runner or a Rail for real, anything else for the quick set.
4. Run single test files and `npm run typecheck` as you go. Never run the full suite (`npm test`): the Gate runs `./verify`, and the full suite runs before every push.
5. Keep every source and test file under 450 lines; split by reason when one grows. A file only some modules may write stays with its owner (`eslint.config.js`, ADR 0006).
6. Never run the real agy or `gh`, never push, never touch `~/.gemini`, `state/` or `projects/` outside your copy. Tests use the stub Adapter and the stub `gh`.
7. **Enforced (Rail):** edits stay inside the `home-builder` Role's files; Roles, Playbooks, lint config, hooks, Checks, ADRs, settings and `./verify` are never yours.
8. **Enforced (Gate):** each new Seam test fails on the base commit and passes on your branch; no lint suppressions.
9. Keep the diff to the acceptance criteria. Change a statement in `guild/README.md` in the same diff as the behaviour it describes; note any `AGENTS.md` change it needs for the Chief (`AGENTS.md` is not yours).

**Final message:** what you built and why this shape, then a `PR summary` section (a diff sketch, call tree or file tree) and a `FOUND (not fixed)` section. Name files by their path from the repo root (`guild/src/x.ts`), never as file:// links or absolute paths.
