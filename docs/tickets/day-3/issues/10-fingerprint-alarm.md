# 10: Fingerprint alarm

**What to build:** before and after every Worker, the Runner fingerprints the Home's machinery (`guild/`, `roles/`, `adapters/`, `playbooks/`, `skills/`) and the installed agy plugin folder. On a mismatch: the Ticket is Blocked "the Home's machinery changed during the run", the Master gets a notification naming the changed files, the plugin is reinstalled, and no new Worker starts until it is. Slips to Day 4 first if the day runs long.

**Blocked by:** 03

**Status:** done

**Model hint:** haiku, checked by the Chief

**Copy-from:** Day 1 ticket 13's follow-up note; `guild/src/adapter.ts` (install).

**Seam:** `guild run` with a stub Worker that changes a file in a temp Home's `roles/`. Catches: detection, Blocked, notification, reinstall before the next Worker. Misses: changes outside the listed folders.

- [x] An unchanged Home lets the run go on
- [x] A changed Role file Blocks the Ticket and the notification names the file
- [x] The plugin is reinstalled before the next Worker starts
- [x] `npm test` passes

## Comments

**Done 2026-11-26** (Haiku subagent in its own worktree, built in parallel with ticket 09, merged by the Chief; Matt's two-axis review; fixes by a follow-up builder). `guild/src/fingerprint.ts` (reads only: a sha256 per file under `guild/`, `roles/`, `adapters/`, `playbooks/`, `skills/` and the installed agy plugin), `guild/src/runner-alarm.ts` (decides). A change Blocks the Ticket, notifies the Master with the changed paths, reinstalls the plugin if it changed, and starts no new Ticket that run if the Home's machinery changed (guild never reverts; the Master checks `git status`). By design, editing the Home's machinery while `guild run` works trips it.

Review fix: with two Workers at once, per-Worker before/after snapshots blamed the wrong Ticket (a reinstall looked like a change to the other Worker), and changes during the Gate went unseen; the Runner now keeps one shared baseline, compares it after each Worker and each Ticket, and refreshes it after handling a change. With Workers inside `bwrap` (ticket 11) they can't reach these folders at all; the alarm stays as the second layer.
