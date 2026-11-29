# Handover to the agy Chief (2026-11-29)

From 2026-11-29 17:00 the Chief is agy, not Claude Code. **What is still open, step by step: [`whats-left.md`](whats-left.md) (updated at the end of 2026-11-29); read it right after this page.** This page is what the next Chief needs that `AGENTS.md`, `docs/built.md` and `adapters/agy/FACTS.md` do not already say. Read those three first; they win on anything they cover.

## Where things stand

- **Day 6 is built:** C1 to C6 (the Ticket's Issue, the Cloud Adapter, checkpoints, the Runner running `where: cloud` Tickets, delivery from a pushed branch, watching). `docs/built.md` has the details.
- **The proof passed:** two real herald Tickets went from Issue to merged PR through Cloud Workers (H-20 directly; H-22 through a second Gate run after its Worker pushed late).
- **Done later on 2026-11-29:** the proof follow-ups (Morning 2), the `guild-tickets` skill, plain Issue/PR titles, and idea B (Morning 1) built by hand, reviewed, pushed and switched on for herald (Parent Ticket IB, closed); proven on a real run the same evening (H-23 to herald PR #32); what to do when the Reviewer asks for changes on the last Attempt is `whats-left.md` section 1.5. Still open: cleanup, GitHub Actions, the retro, the sturdier work (Parent Ticket ST): see `whats-left.md`. Start with `guild today`.

## How to run things now

- **Shortcut:** `guild` runs from any folder as `/mnt/database/Developing/guildhall/guild/bin/guild.ts` (the Master's shell has it as the alias `guild`, plus `gtoday`, `gboard`, `gpeek`). Inside the Home, `npm exec guild --` works too.
- **After any disk trouble:** `git status --short` must be clean and `guild --help` must print no `skipped` line (whats-left 4.1).

- **The Runner's working folders live on the Linux (ext4) disk**, not inside the Home: `GUILD_STATE=$HOME/guild-work/state` and `GUILD_PROJECTS_DIR=$HOME/guild-work/projects`. The Home's own partition is NTFS (mounted through FUSE), which gave I/O errors under heavy file churn on 2026-11-29. Both are set in `~/.bashrc`; the Home has a `guild-work` link to see them (never make `state` itself a link: the Box hides the Home's `state/`); the old NTFS state was moved to `/mnt/database/Developing/guildhall-state-old-ntfs` (delete after chkdsk). Write Tickets with `skills/guild-tickets`.
- **Each Project's Cloud Workers open that Project's own Antigravity remote project:** `cloudProject` in `$GUILD_STATE/projects/<project>.json` (herald-agent and guildhall exist, each with its GitHub repo as a resource and a setup script that runs the repo's `./setup`). A Project without it is Blocked before any Worker, with a message saying what to set.
- **Choose `where: cloud` or `where: local` per Ticket** (header field; default local). Cloud Tickets need the Project's Issue, so the Project needs a GitHub origin.
- **Watch** with `guild board` and `guild peek <ticket>`; a cloud row shows minutes and pushes, not turns.

## Rules learned the hard way

- **Seams go through a process**, never by importing `guild/src` or `adapters/` in a test (lint forbids it). A "pure module plus unit test" Ticket fails; fold the module into the Ticket that wires it in.
- **Tests run again inside `./verify`**, under the whole suite's load. A test that expects a process NOT to stop needs generous timeouts (seconds); say so in the Ticket.
- **Never run tests while a push's full suite runs**: the Runner's timing tests flake under load.
- **Runner tests (`runner-*`) pass only in the main checkout** of the Home (an open Request). Build in a clone if a run is live, but test and commit in the main checkout.
- **Never change the Home's machinery while `guild run` is live**: the fingerprint alarm Blocks the running Ticket.
- **When a Blocked Attempt left good code**, `guild ticket retry` would delete it: copy the files in by reading them (never run git in a Ticket's copy), fix, and commit; copy code files whole but redo README edits by hand (a stale README overwrote newer lines once).
- **Before queuing a Ticket**, check its files against the Role's deny list, the lint doors and the 280-line limit (`guild ticket add` refuses most of this).

## Cloud Worker facts worth knowing (all in FACTS [PR])

- Inside the Box an interactive agy shows welcome pages and a data-sharing consent page; the Adapter answers `[Next]` with Enter and opts out of the consent (the Master's choice).
- agy redraws a running command's status line; the looping check counts command starts by their timestamp.
- Closing the local agy client does not by itself stop the remote agent; the Adapter presses Esc first. Whether Esc stops it was being checked on 2026-11-29 (see "Morning 2").
- A Cloud Worker may not push for a long time on a hard Ticket; its prompt asks for the failing Seam test as the first push within 10 minutes.

## First session for the agy Chief

1. `guild today` (with the two settings above).
2. Add one Request, then add one small Ticket, as a check that the Chief's tools work from agy.
3. Then the Master's morning plan, in order: Morning 1 to 5.
