# 01: `guild ticket add`

**What to build:** the Master (or the Chief) adds a Project Ticket to the Backlog with `guild ticket add <file>`. guild reads the file's header (see the README), refuses a missing or wrong field naming it, and adds a Ticket entry (kind ticket, tagged with its Project, state queued) that points at the file. `guild today` lists it under its Project. Workers stay denied the Backlog and the Ticket files.

**Blocked by:** none

**Status:** done

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/commands/request.ts` (a Backlog command); tests: `guild/test/backlog.test.ts`.

**Seam:** `guild ticket add` and `guild today` run as programs against a temp Home. Catches: header checking, the Backlog entry, today's listing. Misses: nothing the Runner does with it.

- [x] A valid Ticket file is added queued, tagged with its Project, and shows in `guild today`
- [x] Each missing or invalid header field is refused with exit 1 and a one-line reason naming the field
- [x] A file outside `state/tickets/<project>/`, or whose `project:` disagrees with its folder, is refused
- [x] Adding the same file twice is refused, naming the existing Ticket
- [x] `npm test` passes

## Comments

**Done 2026-11-25** (Haiku subagent, checked by the Chief; Matt's two-axis code review). The header parser is `guild/src/ticket.ts` (`readTicket`, `checkTicketFile`), for the Runner to reuse. tasks-axi takes uppercase ids, so a Ticket's id is its file name as is (`H-02-add-lead`). Workers working in the Home are now denied `state/` too (`roles/home.json`).

Review fixes: an empty `  - ` Seam test line now gets its own reason (it was "unreadable line"); the place and Project checks moved out of `backlog.ts` into `ticket.ts`, which also owns the Project-name pattern (it was duplicated); AGENTS.md and the guild README no longer say there is no Ticket command, and the README lists the `state/` denial; the Day 3 README documents the `# ` title line, the id and Seam tests with `red-on-base: no`. Not changed: `readTicket` returning a header or a reason string (the Gate's existing style).
