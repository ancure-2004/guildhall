# 04: FOUND once per Ticket

**What to build:** each Ticket files its FOUND items once, from its last Attempt only. Today every Attempt's FOUND list is filed, so the same finding came in twice in different words (PROOF-01: "`src/old.sh` is not used by anything" and "`src/old.sh` is unused by anything in the project"). The last Attempt has seen the most, so its list is the one that counts. Urgent items still notify at once, but only from the Attempt whose list gets filed. A Ticket that ends Blocked, hard-stopped or interrupted keeps today's rules for whether anything is filed.

**Blocked by:** None (can start immediately)

**Status:** done

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/found.ts` and the tests that drive it (`runner-found*.test.ts`).

**Seam:** `guild run` with the stub Adapter, where Attempt 1 fails at the Gate and Attempt 2 passes, each writing a different FOUND list. Catches: Attempt 1's items being filed, an urgent item from an earlier Attempt notifying, a Ticket with one Attempt losing its items. Misses: two items in one list that mean the same thing (a Reviewer or retro question, not a script's).

- [x] A Ticket with three Attempts files only the third Attempt's FOUND items, each once
- [x] An `[urgent]` item that only an earlier Attempt listed sends no notification
- [x] A one-Attempt Ticket files its items exactly as today
- [x] The end-of-run notification counts only the filed items
- [x] Existing FOUND tests still pass unchanged, except where they asserted earlier Attempts' items are filed (each such change named in the Comments)
- [x] `npm test` passes

## Comments

Work 2026-11-26 (Haiku builder): the Seam tests came first (`guild/test/runner-found-attempts.test.ts`, two tests, both failed before the change). `found.ts` now files only the `lastLog` of the Ticket's last un-interrupted Attempt, once, at the end of the Ticket; `runner-ticket.ts` wraps the old `work` as `workTicket` and `work` calls `fileFound` after it. Interrupted Attempts record no log, so they file nothing (today's rule). Blocked, hard-stop and alarm Tickets still file their last Attempt.

Existing tests changed: none. All 23 FOUND tests pass unchanged, including "the same item repeated by a later Attempt is filed once", which still holds under the new rule.

Docs updated with the behaviour: `found.ts` header, GLOSSARY "Found problem", AGENTS.md Built (Day 3) line.

Not yet ticked: the last box. The full `npm test` was started once and was still running (no output yet) when this commit was made; its result is to be recorded here before the Ticket is set to done.

Full `npm test` (the Chief, 2026-11-26): 308 pass, 0 fail, 370 s. Reviewed on both axes by the Chief. Side effect accepted: an `[urgent]` item now notifies when the Ticket ends rather than when its Attempt's Worker stops, since only then is it known to be the last Attempt.
