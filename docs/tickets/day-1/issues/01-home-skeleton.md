# 01: Home skeleton

**What to build:** the Home's folder layout exists, so every later ticket has a place to put its files. Shared folders (Roles, Playbooks, Adapters, skills) are committed, each with a one-line README saying what belongs there. Private folders (Project Cards, Backlog, Evidence, Projects, state) exist locally and stay gitignored.

**Blocked by:** None (can start immediately).

**Status:** done

**Model hint:** haiku

- [x] Shared folders exist with a one-line README each, matching the spec's names (Roles, Playbooks, Adapters; `skills/` already exists)
- [x] Private folders already listed in `.gitignore` are created locally and `git status` shows none of their contents
- [x] No other files changed

## Comments

- Private folders are not created by hand or committed: `guild` creates each one on first use (`backlog/` on the first `guild request add`, `state/` on the first Gate request, `evidence/` once the Gate writes Evidence on Day 3). `cards/` and `projects/` already exist in the Master's Home. All five stay in `.gitignore`, so `git status` never shows their contents.
