# 11: Landed and follow-up Tickets

**What to build:** "done" is never ambiguous, and changes the Master asks for on an open PR have a path.
- **Landed:** when `guild today` runs, it asks GitHub once for the state of every Ready Ticket's PR. A merged PR's Ticket becomes Landed in the Backlog, and a line is appended to the outcome log. A PR closed without merging is shown, not changed. GitHub being unreachable leaves everything as it was, with one line saying so.
- **Evidence clean-up:** a Landed Ticket's screenshots are deleted from the Evidence repo 30 days after it landed.
- **Follow-ups:** a Ticket whose header names `continues: <ticket>` (a Ready Ticket) works on that Ticket's branch instead of a new one. The Runner re-creates the Ticket's copy (a clone of the Master's copy, ticket 16) from the pushed branch, runs setup, and the work goes through the Gate and the Reviewer as usual, then is pushed to the same PR (no second PR). Day 3's rule that an existing branch Blocks a Ticket stays for every other Ticket.
- `guild today` shows how many Ticket copies exist and the disk they use.

**Blocked by:** 10

**Status:** ready-for-human (built; awaiting the Chief's review)

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/today.ts`, `guild/src/runner-steps.ts` (`addCopy`; `branchExists` there now looks only in the Master's copy, where Ticket branches no longer live, so it is mostly dead: a follow-up Ticket must still be refused when its branch already exists, e.g. in the Ticket's kept copy or on the remote), `guild/test/runner-queue.test.ts` ("a branch that already exists blocks the Ticket").

**Seam:** `guild today` and `guild run` against a fixture Project with a local bare remote, and a stub `gh` that reports each PR as open, merged, closed or unreachable. Catches: a merged PR not marked Landed, a closed one marked Landed, a network failure changing state, old Evidence not deleted or new Evidence deleted, a follow-up opening a second PR, any other Ticket reusing an existing branch. Misses: GitHub's real API shape (ticket 13).

- [x] A merged PR's Ticket becomes Landed, with an outcome line; an open or closed one does not
- [x] With GitHub unreachable, `guild today` still prints the day and changes nothing
- [x] Evidence of Tickets Landed over 30 days ago is deleted; younger Evidence is kept
- [x] A `continues:` Ticket works on the Ready Ticket's branch, and its push updates the same PR
- [x] A Ticket without `continues:` whose branch exists is still Blocked as on Day 3
- [x] `guild today` shows the copy count and their disk use
- [ ] `npm test` passes
- Review fixes (Chief's review): `guild today` counts copies from the top-level listing and measures disk with one `du -sk` under a 1.5 s timeout ("disk use: not measured (took too long)"), and the test harness gives every `guild` call a temp projects folder; delivery records the tip it pushed (`state/runs/<ticket>/pushed.json`) and a follow-up is Blocked unless the fetched branch is that tip; before a follow-up's push `gh pr view` must show the PR open; uploads are recorded (merged into `delivered.json`) before each upload; a Landed Ticket's outcome line is written before it is marked done; `prOf` accepts only a github.com pull link and lives in `backlog.ts`; one `FollowUp` type, one `isSafeRefPart`, `readOutcomes`; a rejected follow-up push says someone pushed first; GLOSSARY has "Follow-up Ticket".
