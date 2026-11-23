# 11: The Chief's AGENTS.md

**What to build:** the real AGENTS.md replaces the temporary one. It is the Chief's always-loaded instructions, at most about 150 lines, pointers only. The Master's preferences move from firstmate's captain file into the Home's private `ABOUT_ME.md`.

**Blocked by:** 03, 04, 05, 06, 10

**Status:** done

**Model hint:** opus

- [x] AGENTS.md is 150 lines or fewer and points to the glossary, ADRs, Roles, Playbooks, Project Cards and `guild` commands instead of repeating them
- [x] The `## Agent skills` block is kept
- [x] Preferences are migrated, not invented; nothing private is committed
- [x] The Chief adds Requests only through `guild`

## Comments

- AGENTS.md is 82 lines: who the Chief is (capture, plan, write Tickets naming Role, Playbook, Seams, model hint; rest while Workers run), read `ABOUT_ME.md` each session, Requests only through `guild request add`, the day through `guild today`, Project Cards loaded only for the Project in hand, the vocabulary rule, a privacy rule for the gitignored paths, a where-things-live table, and a "Built so far, and stubs" list (Runner, Gate, Verifier, Reviewer, board/peek/stats, Backlog Ticket command) so the Chief doesn't assume Day 2+ pieces exist. `## Agent skills` kept verbatim; the "temporary file" status is gone.
- `ABOUT_ME.md` (gitignored, not committed) holds the Master's preferences migrated from firstmate's captain file and says so at the top. Kept: address, plain language, explain-after-finish, go-ahead before work, the Chief doesn't implement, permissions, commit/push habits, model and quota defaults, MCP on demand, two laptops. Dropped: firstmate machinery (herdr sessions, crewmate spawning, hooks, paused review gate), Dental-Clinic-Engine and website-hustle rules (project-specific, belong in a future Project Card), and the dated agenda (stale).
- Stub: `guild` has no Ticket command, so AGENTS.md tells the Chief to ask the Master where to keep Project Tickets until one exists.
