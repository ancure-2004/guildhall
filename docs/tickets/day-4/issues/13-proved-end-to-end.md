# 13: Proved end to end

**What to build:** one real herald Ticket goes the whole way: queued, real agy Worker in the Box, `./setup`, the Gate, the Hydrogen Medium Reviewer, a PR with Evidence and screenshots, Ready, the Master merges, `guild today` marks it Landed. The Chief writes a small, two-way, `visual: yes` herald Ticket for it (the Master approves the Seams first) and runs it with the Master watching. Whatever breaks becomes a fix ticket before the herald safety Check Tickets are queued. The Comments record each step's time, turns, Reviewer findings and anything surprising, like Day 3's ticket 12.

**Blocked by:** 07, 11, 12, 14, 15, 16, 17, 18, H

**Status:** done

**Model hint:** real agy: the Worker on the Master's chosen Builder model, the Reviewer on Hydrogen Medium

**Copy-from:** `docs/tickets/day-3/issues/12-proved-end-to-end.md`.

**Seam:** the real run itself, with its Evidence, outcome line and PR. Catches: anything the stubs hid (GitHub's real API, image rendering, Hydrogen's output format, herald's real setup). Misses: behaviour at scale (the Day 6 retro).

- [x] The Ticket ends Ready with a PR whose body has every section of ticket 10, with screenshots showing in GitHub (linked from the private Evidence repo, so only the Master sees them)
- [x] The Reviewer's real output was parsed (its findings are in the outcome line)
- [x] After the Master merges, `guild today` shows it Landed and the Ticket's copy is gone
- [x] No private word reached herald's public repo (the private list held 7 words; delivery's scan passed both PRs)
- [x] The Comments list each step's time and every problem found, each turned into a ticket or a Request

## Comments

**The real run, 2026-11-27 (the Chief, the Master watching).** Two herald Tickets, so the screenshots could show the change: H-13A, a `global.autopilot` journey for the profile menu (Verifier-keeper, `visual: no`), then H-13B, renaming the profile menu's "Day Schedule" to "Evening Sprint" (Builder, `visual: yes`). Builder model `gemini-4-hydrogen-low` (the Master's choice); Reviewer `gemini-4-hydrogen-medium`. Before the run: herald PRs #13 (`./setup`, server list, a Verifier that puts back files its checks change) and #14 (`VERIFY_JOURNEYS`) merged; the private Evidence repo made; the private list written by the Master (7 words, leaving out what is already public).

- **H-13A:** Blocked after 3 Attempts (348 s, 66 s, 64 s; 28 turns). The Worker's work was fine; the Gate refused every file in the copy (finding 1).
- **H-13A2 (the same Ticket, after the fix):** Ready, PR #15. 1 Attempt, 33 turns, 1,322 s. Setup about 2 min. The Worker ran `./verify` about 8 times to get its locators right, about 18 min (finding 2). Gate and `./verify` 2 min; Reviewer 1 min, no must-fix, one suggestion (scope the clock-icon locator to the sidebar). Push, privacy scan and PR under a minute; the copy deleted. Merged by the Master; Landed.
- **H-13B:** Ready, PR #16. 1 Attempt, 10 turns, 558 s (672 s with setup). The before run on the base found 3 of 3 base screenshots; the profile-menu pair shows "Day Schedule" before and "Evening Sprint" after. Reviewer no must-fix. Merged by the Master; `guild today` marked H-13A2 and H-13B Landed, with outcome lines.

**Problems found, each fixed or filed:**
1. Fixed (`9ae856f`): on the NTFS drive every file shows executable, so the Gate saw every file changed and no herald Ticket could pass. Modes now come from the base when the Project's own `core.fileMode` is false, as git does. PROOF-05 had passed only because its test Project sat in `/tmp`.
2. Fixed (`73aab70`): a Verifier-keeper debugging a journey reran the whole `./verify`. The Role now names `VERIFY_JOURNEYS=<feature> ./verify`.
3. Fixed (`73aab70`): the PR Summary showed a Builder's fenced sketch as escaped backticks. It is now a code block under a fence its own backticks cannot close.
4. Filed (Request): the screenshot table also lists Playwright's HTML-report copies.
5. Filed (Request, herald): the after screenshot was taken before the charts loaded.
6. Filed (Request): a later `guild run` re-marked the already-Blocked H-13A as "stopped while in flight", overwriting its reason in `guild today` (the outcome log keeps the original).
7. The Master's request (`fb29426`): the Summary now opens with the Ticket's title and up to three sentences of its "What to fix", and Guild marks a diff-shaped block `diff` so GitHub colours it. PR #16's description was updated by hand to the new shape (`gh pr edit` fails on GitHub's retired classic-Projects API; the REST API worked).

**Also learned:** herald's public repo already holds the Master's real name (the default profile name, and the commit author) and 405 clinics' data, so those are not on the private list (they would Block every PR and protect nothing). That is the Master's decision, kept with the existing Request about the hardcoded name.
