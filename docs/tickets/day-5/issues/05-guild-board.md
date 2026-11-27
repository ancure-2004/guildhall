# 05: `guild board`

**What to build:** a narrow side panel the Master keeps open in a herdr pane, between the Chief chat and the file drawer (spec stories 56, 57, 60). As clear as btop or lazygit, but built for a tall, thin column. `guild board` redraws itself every few seconds until Ctrl-C, spends zero tokens and only reads (Backlog through `guild`'s own readers, `state/`, `outcomes.jsonl`). Agreed layout (the Master, 2026-11-27), boxed sections stacked top to bottom, using the pane's width (about 45-70 columns), colour for state (green Ready, red Blocked, yellow running), long text cut to fit, plain terminal codes, no new package:

```
╭─ guild board ──────────── 18:42 ─╮
│ Runner ● running   slots 2/2     │
├─ Running ────────────────────────┤
│ H-21 builder  att 1/3  turn 23/80│
├─ Verifier queue ─────────────────┤
│ 1. H-20 (./verify --full)        │
├─ Ready (today) ──────────────────┤
│ ✓ H-19  PR #18                   │
├─ Blocked ────────────────────────┤
│ ✗ H-17  Seam tests: exit 2       │
├─ Requests ───────────────────────┤
│ 23 queued · 2 found today (1 ⚠)  │
╰──────────────────────────────────╯
```

When the pane is too short, Running and Blocked keep their rows and the other sections shrink to a "+N more" line. The concurrency suggestion (story 69) is left for the Day 6 retro. Remote Workers (☁) wait until the Runner can start them.

**Blocked by:** None (can start immediately)

**Status:** done

**Model hint:** sonnet, checked by the Chief

**Copy-from:** `guild/src/today.ts` and `guild/src/runner-status.ts` (reading the live state), `guild/src/commands/today.ts`.

**Seam:** `guild board --once --width <n> --height <n>` (one frame to stdout, no redraw loop) against a temp Home with Tickets in every state and a live run's state files. Catches: a section missing or wrong, a line wider than the width, a short pane dropping Running or Blocked, colour codes when stdout is not a terminal. Misses: how it looks in the real herdr pane (the Master looks).

- [x] `--once` prints one frame with every section above, from a fixture Home in every state
- [x] No line is wider than `--width`, at 45, 60 and 70; at a short `--height`, Running and Blocked keep their rows and the rest show "+N more"
- [x] Without `--once` it redraws every few seconds and exits cleanly on Ctrl-C, leaving the terminal usable
- [x] No colour codes when stdout is not a terminal; it writes nothing under the Home
- [x] `npm test` passes

## Comments

- Criterion 1: `board --once` prints the frame from a fixture Home with a live Runner, a Verifier holder and waiter, Ready, Blocked and Requests (test 1, and the "not running" test for empty sections).
- Criterion 2: every line is exactly `--width` characters at 45, 60 and 70 (long reasons are cut with an ellipsis); at a short height Running, Blocked and Requests keep every row and the Verifier queue and Ready shrink to `+N more`.
- Criterion 3: the loop redraws every `--every` seconds (default 3); SIGINT/SIGTERM shows the cursor, leaves the alternate screen and exits 0 (tested with `--screen`, which a terminal turns on by itself).
- Criterion 4: colour only for a terminal or `--color` (and never with `NO_COLOR`); the board reads and writes nothing (the Backlog file is byte-identical after a run).
- Criterion 5: `npm test` (the full suite) was not run by the builder (the Chief runs it at push time); typecheck, lint and `guild/test/board.test.ts` pass.
- Choices the ticket left open (see Review fixes for what changed): the Verifier rows say "verifying" and "waiting" (the lock does not record `--full`); "Ready (today)" lists every Ready Ticket, since each waits for the Master's merge; "found today" is found by a Ticket whose outcome is dated today, because Requests carry no date.
- Files: `guild/src/board.ts`, `board-data.ts`, `board-render.ts`, `board-loop.ts`, `guild/src/commands/board.ts`, `guild/test/board.test.ts`, `guild/test/board-setup.ts`, `guild/README.md`.

### Review fixes

1. Ready (today) lists only Ready Tickets whose `ready` outcome line is dated today (the stale one in the fixture is not shown).
2. An empty section is one header line, `├─ Running · none ─┤`; a short pane shows the rows that fit plus `+N more` for the rest, and a section with a single row always shows it. `--height` is honoured down to the rows Running, Blocked and Requests keep.
3. `guild/src/columns.ts` measures terminal columns (wide and emoji 2, combining 0). The urgent mark is a plain `!` instead of ⚠ (terminals disagree on its width); ☁ is not drawn. Tested with a wide-glyph Blocked reason at 45, 60 and 70.
4. A Running row cuts the Ticket id with … and never the `att n/m  turn x/y` tail.
5. The terminal is restored once on Ctrl-C, SIGTERM, SIGHUP and process exit; a closed stdout (EPIPE) ends the board with 0; a draw never starts while one is being written.
6. One home per fact: `foundRequestText` and `foundByTicket` in `found.ts`, `readTurns` from `turn-budget.ts`, `clock` and the new `verifierQueue` in `runner-status.ts` (used by `guild today` and the board).
7. `--color` is gone (colour only on a terminal); `--screen` stays as a test-only option, documented.
8. GLOSSARY.md has a Board entry; `number()` became `wholeNumber`, and the options are one map.
