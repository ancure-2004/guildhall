# 06: Backlog through `guild`

**What to build:** the Master's Requests are saved exactly as said, tagged by Project, and the day's work is visible in one list. `guild request add "<text>" --project <name|home>` stores a Request through tasks-axi in the private Backlog, and `guild today` lists active Requests and Tickets across all Projects. Only `guild` touches the Backlog.

**Blocked by:** 02

**Status:** done

**Model hint:** opus

- [x] Request text is stored verbatim with kind `request` and its Project tag
- [x] `guild today` shows active Requests and Tickets grouped by Project
- [x] **Stub:** the Runner's live state shows as "Runner: not running" until Day 3
- [x] Tests use a temporary Backlog file, never the real one

## Comments

- Code: `guild/src/backlog.ts`, tests: `guild/test/backlog.test.ts`. The Backlog file is `backlog/backlog.md` in the Home (gitignored); `GUILD_BACKLOG=<file>` overrides it, and every test sets it to a temp file.
- Verbatim: the full Request text goes in the tasks-axi body exactly as said; the title is its first non-empty line (cut at 80 characters), because tasks-axi titles must be one line. Ids are minted with prefix `rq`.
- Project check: tasks-axi validates neither kind nor repo, so guild accepts `home` or a lowercase name (`[a-z0-9][a-z0-9._-]*`). There is no Project registry yet; checking against real Project clones or Cards is left for when one exists.
- `guild today` reads `tasks-axi list --fields held,blocked` (TOON) and drops done items; tasks-axi reports held and blocked items as `queued`, so guild relabels them. guild does not write Tickets yet (planning comes later); tests seed them with tasks-axi directly.
- **Stub:** Runner state is the fixed line "Runner: not running" until Day 3.
