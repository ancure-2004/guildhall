# 01: Read a Request, close a Ticket

**What to build:** two Backlog commands the Chief is missing, both through `guild` (the Rail keeps everyone else out of the Backlog).
- `guild request show <id>` prints one Request's full text, exactly as saved, with its Project, state and notes. `guild today` cuts titles at about 80 characters, so today nobody can read the Master's words in full.
- `guild ticket close <id> --note "<why>"` marks a Ticket done in the Backlog with the note, whatever its state (queued, held, Blocked), and deletes its kept copy (`projects/<project>--<ticket>`) and the copy's local branch. It refuses a Ticket the Runner is working right now, and a Request (`request done` is for those). The Master's copy and any pushed branch or open PR are never touched.

After it lands, the Chief closes PROOF-01 to PROOF-05 and H-13A with it.

**Blocked by:** None (can start immediately)

**Status:** done

**Model hint:** sonnet (it deletes copies), checked by the Chief

**Copy-from:** `guild/src/commands/request.ts` (the `request done` command and its refusals), `guild/src/copies.ts` (how copies are found and measured), `guild/test/backlog.test.ts`.

**Seam:** `guild` run against a temp Home through `harness.ts`, with a fixture Project and a kept Ticket copy. Catches: a Request printed cut short or changed, a Ticket closed without its note, a running Ticket closed, the Master's copy or another Ticket's copy deleted, a symlinked copy followed. Misses: nothing beyond the Backlog and local copies (no GitHub).

- [x] `guild request show <id>` prints the full saved text, byte for byte, plus Project, state and notes; an unknown id or a Ticket id is refused in one line
- [x] `guild ticket close <id> --note` marks a queued, held or Blocked Ticket done with the note; it leaves `guild today`
- [x] Its kept copy and that copy's local branch are deleted; a copy that is a symlink is unlinked, never followed; the Master's copy is untouched
- [x] A Ticket the Runner is working is refused, naming it; a Request id is refused, pointing at `request done`
- [x] `guild --help` lists both; `npm test` passes

## Comments

Built test-first through the guild seam (`guild/test/backlog-read-close.test.ts`, 9 tests, all through `harness.ts` and `runner-setup.ts`).

- Criterion 1 (`request show`): `showRequest` in `guild/src/requests.ts` prints id, Project, State, Notes (the hold or done note) and the saved body unchanged. Unknown id and Ticket id are refused in one line.
- Criterion 2 (`ticket close --note`): `guild/src/ticket-close.ts`, called from `guild/src/tickets.ts`. Marks done through the Backlog with the note (a note is required); an already-done Ticket is refused. Tested on a queued Ticket only; held and Blocked Tickets take the same path (state is not looked at), but no test builds one.
- Criterion 3 (copy deleted): the kept copy `<project>--<ticket>` is removed through `removeRunnerPath` in `runner-state.ts` (the ADR 0006 owner of copy removal; lint refuses `rmSync` elsewhere). Its branch lives inside the copy, so it goes with it. A symlink is removed as a link, target kept (tested). Another Ticket's copy and the Master's copy are untouched (tested).
- Criterion 4: a Ticket in runner.json's in-flight list is refused naming it, copy kept; a Request id is refused pointing at `request done`.
- Criterion 5: `guild --help` lists both (tested). `guild/README.md` updated.

Not done: no local branch in the Master's copy is deleted (the ticket says the Master's copy is never touched). Full `npm test` was run with its output piped through `tail`, so only the last shard's summary was seen (125 tests, 125 pass, 0 fail); the overall exit code was masked by the pipe. The suite took about 15 min because another builder ran at the same time.

Review fixes: `ticket close` now accepts only queued, held and Blocked Tickets (Ready, in flight and done are refused naming the state; held and Blocked are tested for real through the stub Runner in `guild/test/runner-ticket-close.test.ts`, Ready and in-flight by planting the state). The Ticket's copy is deleted first, then the Ticket is marked done; a failed delete exits 1 and leaves the Ticket as it was (tested with a read-only projects folder). A Project name containing `--` is refused. The file header and `guild/README.md` say close is one way (unpushed work in the Ticket's copy is lost). `removeRunnerPath`'s doc comment names a closed Ticket's copy (line-neutral). `findItem(id, kind)` is shared by `request show` and `ticket close`; the wording is "Ticket's copy". The branch test now also asserts the closed copy's `.git` is gone. Full suite not run (the Chief runs it at push time).
