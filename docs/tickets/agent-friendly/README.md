# Agent-friendly tickets

Source: no spec. These are four small changes to the Home taken from the "agent-friendly architecture" rules (the correct path takes fewer decisions; forbidden paths fail mechanically; each durable value has one writer; new work adds files, not branches in shared roots; exceptions are narrow and explained). The reasons are recorded in `docs/adr/0006-rules-live-at-the-strongest-layer.md` (ticket 01). Read `GLOSSARY.md` and `docs/adr/` first.

Rules for every ticket:
- Test-first with `npm test`; code tested only through the `guild` seam.
- Done before Day 2 adds new `guild` commands and the Runner.

Graph: 01 first. 02 after 01. 03 after 01. 04 after 03. A later ticket (not yet written) adds the comment rule and disable-reason rule, warn first.
