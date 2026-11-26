# 04: FOUND once per Ticket

**What to build:** each Ticket files its FOUND items once, from its last Attempt only. Today every Attempt's FOUND list is filed, so the same finding came in twice in different words (PROOF-01: "`src/old.sh` is not used by anything" and "`src/old.sh` is unused by anything in the project"). The last Attempt has seen the most, so its list is the one that counts. Urgent items still notify at once, but only from the Attempt whose list gets filed. A Ticket that ends Blocked, hard-stopped or interrupted keeps today's rules for whether anything is filed.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/found.ts` and the tests that drive it (`runner-found*.test.ts`).

**Seam:** `guild run` with the stub Adapter, where Attempt 1 fails at the Gate and Attempt 2 passes, each writing a different FOUND list. Catches: Attempt 1's items being filed, an urgent item from an earlier Attempt notifying, a Ticket with one Attempt losing its items. Misses: two items in one list that mean the same thing (a Reviewer or retro question, not a script's).

- [ ] A Ticket with three Attempts files only the third Attempt's FOUND items, each once
- [ ] An `[urgent]` item that only an earlier Attempt listed sends no notification
- [ ] A one-Attempt Ticket files its items exactly as today
- [ ] The end-of-run notification counts only the filed items
- [ ] Existing FOUND tests still pass unchanged, except where they asserted earlier Attempts' items are filed (each such change named in the Comments)
- [ ] `npm test` passes
