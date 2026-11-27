# 01: Read a Request, close a Ticket

**What to build:** two Backlog commands the Chief is missing, both through `guild` (the Rail keeps everyone else out of the Backlog).
- `guild request show <id>` prints one Request's full text, exactly as saved, with its Project, state and notes. `guild today` cuts titles at about 80 characters, so today nobody can read the Master's words in full.
- `guild ticket close <id> --note "<why>"` marks a Ticket done in the Backlog with the note, whatever its state (queued, held, Blocked), and deletes its kept copy (`projects/<project>--<ticket>`) and the copy's local branch. It refuses a Ticket the Runner is working right now, and a Request (`request done` is for those). The Master's copy and any pushed branch or open PR are never touched.

After it lands, the Chief closes PROOF-01 to PROOF-05 and H-13A with it.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

**Model hint:** sonnet (it deletes copies), checked by the Chief

**Copy-from:** `guild/src/commands/request.ts` (the `request done` command and its refusals), `guild/src/copies.ts` (how copies are found and measured), `guild/test/backlog.test.ts`.

**Seam:** `guild` run against a temp Home through `harness.ts`, with a fixture Project and a kept Ticket copy. Catches: a Request printed cut short or changed, a Ticket closed without its note, a running Ticket closed, the Master's copy or another Ticket's copy deleted, a symlinked copy followed. Misses: nothing beyond the Backlog and local copies (no GitHub).

- [ ] `guild request show <id>` prints the full saved text, byte for byte, plus Project, state and notes; an unknown id or a Ticket id is refused in one line
- [ ] `guild ticket close <id> --note` marks a queued, held or Blocked Ticket done with the note; it leaves `guild today`
- [ ] Its kept copy and that copy's local branch are deleted; a copy that is a symlink is unlinked, never followed; the Master's copy is untouched
- [ ] A Ticket the Runner is working is refused, naming it; a Request id is refused, pointing at `request done`
- [ ] `guild --help` lists both; `npm test` passes
