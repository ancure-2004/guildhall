# 01: `guild ticket add`

**What to build:** the Master (or the Chief) adds a Project Ticket to the Backlog with `guild ticket add <file>`. guild reads the file's header (see the README), refuses a missing or wrong field naming it, and adds a Ticket entry (kind ticket, tagged with its Project, state queued) that points at the file. `guild today` lists it under its Project. Workers stay denied the Backlog and the Ticket files.

**Blocked by:** none

**Status:** proposed, waiting for the Master's approval

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/commands/request.ts` (a Backlog command); tests: `guild/test/backlog.test.ts`.

**Seam:** `guild ticket add` and `guild today` run as programs against a temp Home. Catches: header checking, the Backlog entry, today's listing. Misses: nothing the Runner does with it.

- [ ] A valid Ticket file is added queued, tagged with its Project, and shows in `guild today`
- [ ] Each missing or invalid header field is refused with exit 1 and a one-line reason naming the field
- [ ] A file outside `state/tickets/<project>/`, or whose `project:` disagrees with its folder, is refused
- [ ] Adding the same file twice is refused, naming the existing Ticket
- [ ] `npm test` passes
