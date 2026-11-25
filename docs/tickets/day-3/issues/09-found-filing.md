# 09: FOUND filing

**What to build:** when a Worker exits, the Runner reads its final message for a `FOUND (not fixed)` section and files each item as a Request tagged with the Ticket's Project and naming the Ticket that found it. An `[urgent]` item sends one desktop notification at once. When `guild run` ends, one notification says how many Tickets are held and Blocked and how many FOUND items were filed. Notifications go through a small replaceable sender, so tests record them instead of showing them.

**Blocked by:** 03

**Status:** done

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/commands/request.ts` (adding a Request).

**Seam:** `guild run` with a stub Worker whose final message holds FOUND items. Catches: filing, tags, urgent notification, the end-of-run count. Misses: Workers that format the section differently (seen in ticket 12).

- [x] Each FOUND item becomes a Request with the Project and the finding Ticket
- [x] An `[urgent]` item sends exactly one notification at once
- [x] No FOUND section files nothing
- [x] The end-of-run notification counts held, Blocked and FOUND
- [x] `npm test` passes

## Comments

**Done 2026-11-26** (Haiku subagent in its own worktree, built in parallel with ticket 10, merged by the Chief; Matt's two-axis review; fixes by a follow-up builder). Groundwork by the Chief: one notification sender, `guild/src/notify.ts` (`GUILD_NOTIFY`, else `notify-send`, else stderr). `guild/src/found.ts` reads the last `FOUND (not fixed)` section of the Attempt's `worker.log`, files each item as a Request `<item> (found by Ticket <id>)` for the Ticket's Project (once per Ticket), notifies at once for `[urgent]` items, and sends one "run finished" notification counting held, Blocked and found problems. Not test-first: the builder wrote the code before its tests and said so; the review then tested the parser harder.

Found in building: the Roles asked for "one line each" but never said how a line starts, so plain lines were missed; the Roles now say "one `- ` line each (or `- none`)". Review fixes: the parser reads the markdown real Workers write (numbered items, `**[urgent]**`, wrapped lines, code fences); items are filed on every Worker exit (alarm, hard stop, Adapter error) except an interrupt; the end-of-run notification is sent on every end, interrupt included.
