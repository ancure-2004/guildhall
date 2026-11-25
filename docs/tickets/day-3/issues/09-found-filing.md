# 09: FOUND filing

**What to build:** when a Worker exits, the Runner reads its final message for a `FOUND (not fixed)` section and files each item as a Request tagged with the Ticket's Project and naming the Ticket that found it. An `[urgent]` item sends one desktop notification at once. When `guild run` ends, one notification says how many Tickets are held and Blocked and how many FOUND items were filed. Notifications go through a small replaceable sender, so tests record them instead of showing them.

**Blocked by:** 03

**Status:** proposed, waiting for the Master's approval

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/commands/request.ts` (adding a Request).

**Seam:** `guild run` with a stub Worker whose final message holds FOUND items. Catches: filing, tags, urgent notification, the end-of-run count. Misses: Workers that format the section differently (seen in ticket 12).

- [ ] Each FOUND item becomes a Request with the Project and the finding Ticket
- [ ] An `[urgent]` item sends exactly one notification at once
- [ ] No FOUND section files nothing
- [ ] The end-of-run notification counts held, Blocked and FOUND
- [ ] `npm test` passes
