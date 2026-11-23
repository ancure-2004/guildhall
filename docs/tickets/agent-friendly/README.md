# Agent-friendly tickets

Source: no spec. These are five small changes to the Home taken from the "agent-friendly architecture" rules (the correct path takes fewer decisions; forbidden paths fail mechanically; each durable value has one writer; new work adds files, not branches in shared roots; exceptions are narrow and explained). The reasons are recorded in `docs/adr/0006-rules-live-at-the-strongest-layer.md` (ticket 01). Read `GLOSSARY.md` and `docs/adr/` first.

Rules for every ticket:
- Test-first with `npm test`; code tested only through the `guild` seam.
- Done before Day 2 adds new `guild` commands and the Runner.

Graph: 01 first. 02 after 01. 03 after 01. 04 after 03. 05 after 01. 06 after 01 (a sweep of the text rules; its list feeds the retro).

Ticket 05 adds the doc-comments-only rule. It replaces the planned disable-reason rule with `linterOptions.noInlineConfig`: the only comment allowed is a `/** */` doc comment directly above the code it explains, and inline disable comments do nothing.
