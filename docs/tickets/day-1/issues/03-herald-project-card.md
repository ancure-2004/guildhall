# 03: herald Project Card

**What to build:** a private one-page Project Card for herald-agent (stack, commands, how to verify, conventions, current focus, delivery and merge settings), read only when working on herald. herald is reachable from the Home's Projects folder.

**Blocked by:** 01

**Status:** done

**Model hint:** opus

- [x] Card is one page and drawn from herald's own repo docs and firstmate's herald notes, not invented
- [x] Card holds private details only; anything herald's repo already says is pointed to, not copied (spec story 76)
- [x] herald-agent is reachable under the Home's Projects folder (link, not a second clone; 8 GB RAM)
- [x] Nothing private is committed

## Comments

- Card at `cards/herald.md` (45 lines, gitignored). herald reachable at `projects/herald-agent`, a symlink to firstmate's clone (gitignored). `git status` shows nothing under either.
- Unknowns: last pass/fail of each suite (not run); owner of 3 uncommitted changes in herald's working tree. Gaps found: ports are hardcoded (start.sh, UI probes), not env-driven (story 80); no frontend eslint (story 82); `probe.mjs` defaults outputs to the stale `PersonalOS and CRM` path.
