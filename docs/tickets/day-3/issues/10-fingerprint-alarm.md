# 10: Fingerprint alarm

**What to build:** before and after every Worker, the Runner fingerprints the Home's machinery (`guild/`, `roles/`, `adapters/`, `playbooks/`, `skills/`) and the installed agy plugin folder. On a mismatch: the Ticket is Blocked "the Home's machinery changed during the run", the Master gets a notification naming the changed files, the plugin is reinstalled, and no new Worker starts until it is. Slips to Day 4 first if the day runs long.

**Blocked by:** 03

**Status:** proposed, waiting for the Master's approval

**Model hint:** haiku, checked by the Chief

**Copy-from:** Day 1 ticket 13's follow-up note; `guild/src/adapter.ts` (install).

**Seam:** `guild run` with a stub Worker that changes a file in a temp Home's `roles/`. Catches: detection, Blocked, notification, reinstall before the next Worker. Misses: changes outside the listed folders.

- [ ] An unchanged Home lets the run go on
- [ ] A changed Role file Blocks the Ticket and the notification names the file
- [ ] The plugin is reinstalled before the next Worker starts
- [ ] `npm test` passes
