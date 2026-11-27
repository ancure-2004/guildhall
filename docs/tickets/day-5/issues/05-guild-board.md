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

**Status:** ready-for-agent

**Model hint:** sonnet, checked by the Chief

**Copy-from:** `guild/src/today.ts` and `guild/src/runner-status.ts` (reading the live state), `guild/src/commands/today.ts`.

**Seam:** `guild board --once --width <n> --height <n>` (one frame to stdout, no redraw loop) against a temp Home with Tickets in every state and a live run's state files. Catches: a section missing or wrong, a line wider than the width, a short pane dropping Running or Blocked, colour codes when stdout is not a terminal. Misses: how it looks in the real herdr pane (the Master looks).

- [ ] `--once` prints one frame with every section above, from a fixture Home in every state
- [ ] No line is wider than `--width`, at 45, 60 and 70; at a short `--height`, Running and Blocked keep their rows and the rest show "+N more"
- [ ] Without `--once` it redraws every few seconds and exits cleanly on Ctrl-C, leaving the terminal usable
- [ ] No colour codes when stdout is not a terminal; it writes nothing under the Home
- [ ] `npm test` passes
