# 19: Home builder mode

**What to build:** the Runner can build the Home itself. A clone of Guildhall becomes a Project (`projects/guildhall`), so a Home ticket can be queued as a Guild Ticket and worked by a real agy Worker in the Box, judged by the Gate, reviewed by the Reviewer and delivered as a PR, like any herald Ticket. The Chief keeps planning, reviewing and the security-heavy work (the Backlog Request "Home builder mode"; the Master approved the Role, the Playbook and the `./verify` scope on 2026-11-27).

- **Guildhall as a Project:**
  - `./setup` at the root: `npm ci`.
  - `checks/lint.json`: the Home's eslint.
  - No `checks/servers.json`: the Home has no app.
  - A private Card `cards/guildhall.md`.
- **`./verify`:** typecheck, lint and the quick set (every test file except `runner*` and `rail-*`), plus the `runner*` and `rail-*` test files the Ticket changed or names in its `seam-tests`. That is about 3-4 minutes. The full suite still runs before every push (ADR 0009), so a break the narrower set misses is caught there.
  - Exit codes: 0 all passed, 1 a test failed, 2 could not run.
  - It honours `VERIFY_BASE` for "changed".
- **Role `home-builder`** (`roles/home-builder.md` and `.json`). It works like the Builder, but it may never touch the parts that guard everything else, even in a copy:
  - Denied: `roles/**`, `playbooks/**`, `eslint.config.js`, `.githooks/**`, `checks/**`, `docs/adr/**`, `guild.config.json`, `AGENTS.md`, `CLAUDE.md`, `verify` and `setup`.
  - A Worker therefore cannot weaken a Role, a lint rule, the commit hook, a cap or the Verifier to make its own work pass. Those stay Chief and Master work.
- **Playbook `home-ticket`** (`playbooks/home-ticket.md`, at most 22 lines). How to build a Home ticket, after ADR 0009:
  - Test-first through the guild seam (`harness.ts`, never importing `guild/src` or `adapters/`).
  - Commit after each small green step.
  - Files under 300 lines.
  - Never run the real agy or `gh`, never push.
  - End with the PR summary and the FOUND section.
- **The Home's own protection:** the Home-wide denies (`roles/home.json`) apply only to the real Home folder, never to a Ticket's copy under `projects/`. Keep it that way, and prove it with a test.
  - The fingerprint alarm still watches the real Home's machinery while a Worker builds a copy.

**Blocked by:** 10, 11 (delivery and copies). The Master chose to build it before 13; 13 then proves the whole path last.

**Status:** ready-for-human (built, reviewed; `npm test` runs with the next push)

**Model hint:** sonnet for the Runner-side pieces (the Role, the Home-copy test); the Chief writes `./setup`, `./verify`, the Playbook and the Card.

**Copy-from:**
- `roles/builder.md` and `roles/builder.json` (the Role)
- `playbooks/feature.md` (the Playbook)
- herald's `./setup` and `./verify` entry (ticket H)
- `docs/adr/0009-*.md` (how we build)

**Seam:**
- In a fresh Guildhall clone: `./setup`, then `./verify`, which passes with a clean `git status`.
- `guild hook pre-tool-use` JSON for the `home-builder` Role with a copy under `projects/`.

**Catches:**
- a guarded file writable by a Worker
- a Home-wide deny wrongly blocking a copy, or wrongly not blocking the real Home
- `./verify` missing a changed `runner*` test
- setup touching anything outside the copy

**Misses:** a real Home Ticket run (the first one after 13).

- [x] In a fresh Guildhall clone, `./setup` then `./verify` passes, and `git status` is clean
- [x] `./verify` runs the quick set plus the changed or named `runner*`/`rail-*` files; times noted in the Card (times for the Card: the Chief)
- [x] The `home-builder` Role is denied every guarded path above, in a copy under `projects/`
- [x] The Home-wide denies still block the real Home and do not block a copy
- [x] `playbooks/home-ticket.md` exists within the Playbook cap; `checks/lint.json` names eslint
- [ ] `npm test` passes
