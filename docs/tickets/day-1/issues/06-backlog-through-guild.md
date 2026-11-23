# 06: Backlog through `guild`

**What to build:** the Master's Requests are saved exactly as said, tagged by Project, and the day's work is visible in one list. `guild request add "<text>" --project <name|home>` stores a Request through tasks-axi in the private Backlog, and `guild today` lists active Requests and Tickets across all Projects. Only `guild` touches the Backlog.

**Blocked by:** 02

**Status:** ready-for-agent

**Model hint:** opus

- [ ] Request text is stored verbatim with kind `request` and its Project tag
- [ ] `guild today` shows active Requests and Tickets grouped by Project
- [ ] **Stub:** the Runner's live state shows as "Runner: not running" until Day 3
- [ ] Tests use a temporary Backlog file, never the real one
