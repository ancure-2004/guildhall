---
name: project-goals
description: Define, update, or evaluate a project's measurable goals in .guild/GOALS.md across the project and its subsystems. Use when setting success criteria, scoping a milestone, or checking whether proposed work moves a real goal.
---

# Project Goals

Maintain `.guild/GOALS.md` inside the project repo so every Ticket, slice, and review is judged against explicit success criteria rather than vibes.

## When to run

- Starting a milestone or scoping a new subsystem.
- Reprioritizing work or checking whether an ask is worth building.
- After a milestone ships, to update what success now looks like.

## Process

1. **Read context first:** Read existing `.guild/GOALS.md`, `.guild/PRINCIPLES.md`, and recent specs or docs.
2. **Make outcomes measurable:** Define project-level outcomes and per-subsystem success criteria tied to a real check, metric, or observable user outcome (e.g., latency, reliability, zero-flake, UX bar).
3. **Write explicit Non-Goals:** List what is intentionally out of scope so Coordinators and Workers do not gold-plate.
4. **Keep public and private separate:** Never put private business targets, revenue figures, or personal notes in `.guild/GOALS.md`. Store those in private Home `state/projects/<project>/notes.md` or `MEMORY.md`.

## Output format

Update `.guild/GOALS.md` with concise Markdown sections:

```markdown
# Goals

## Project Goals
- <Measurable outcome and how it is verified.>

## Subsystem Goals
### <Subsystem>
- <Measurable outcome and how it is verified.>

## Non-Goals
- <Explicitly out-of-scope item.>
```
