# Guildhall

The Master's Home repo: one place to plan and run AI-agent work across every Project, where an agent's cheapest path is also the correct one and finished work comes with Evidence.

## Status

Design settled on 2026-11-23 in a grill-with-docs session. Nothing is built yet. Next step is Day 1 of the pilot plan in the spec.

## Read before working here

- `GLOSSARY.md`: the language of this Home. Use these terms exactly.
- `docs/adr/`: decisions already made, with reasons. Don't reopen them without new evidence.
- `docs/specs/0001-guildhall-pilot.md`: what to build and in what order (83 user stories, 7-day plan).

When working in a Project, read that Project's own `GLOSSARY.md` and `AGENTS.md`. Never mix the two vocabularies: in herald, "Lead" means a sales lead.

## Agent skills

### Issue tracker

Local markdown: build tickets live in `docs/tickets/<feature>/issues/`, specs in `docs/specs/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five roles (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`) as `Status:` lines. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md` plus `docs/adr/`. See `docs/agents/domain.md`.

## Maintaining this file

This file is temporary until Day 1 replaces it with the Chief's real AGENTS.md, hard-capped at about 150 lines. Keep only pointers here, never content.
