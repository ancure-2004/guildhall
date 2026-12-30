---
name: empirical-research
description: Evaluate a new ask, idea, or foundational change against .guild/PRINCIPLES.md and .guild/GOALS.md using direct empirical checks before writing Tickets or code. Use before irreversible/architectural work or when assumptions need proof.
---

# Empirical Research

Prevent speculative engineering by checking assumptions against the real codebase, real tools, and `.guild/PRINCIPLES.md` + `.guild/GOALS.md` before slicing work.

## When to run

- Foundational or one-way-door changes (schema redesigns, major architecture shifts).
- Unfamiliar APIs, CLIs, or external tools whose real behavior is unverified.
- Ideas whose payoff is unclear. Skip for small 1-5 file low-risk tasks.

## Process

1. **Read the project brain:** Read `.guild/PRINCIPLES.md` and `.guild/GOALS.md`, plus any relevant private Home context in `state/projects/<project>/MEMORY.md` and `topics/`.
2. **State the question and riskiest assumptions:** Write down what is being proposed and the 1-3 assumptions most likely to be wrong.
3. **Check empirically:** Read the actual code, run read-only commands, smoke-test real CLI/API outputs, or measure timings. Record observed facts, not guesses.
4. **Evaluate against Principles and Goals:**
   - Does this move a real goal in `.guild/GOALS.md`?
   - Does it respect `.guild/PRINCIPLES.md`?
   - What is the simplest reversible path?
5. **Save durable notes privately:** Store detailed research notes in private Home `state/projects/<project>/topics/<topic>.md`, and add a 1-3 line pointer in `state/projects/<project>/notes.md` or `MEMORY.md` if worth recalling. Never leak private notes into `.guild/`.

## Output format

Return a short decision brief:

```markdown
## Question
<One line stating the ask or hypothesis.>

## Empirical Findings
- <Observed fact from code, CLI, test, or measurement.>

## Alignment with Principles & Goals
- <How this fits or conflicts with .guild/PRINCIPLES.md and .guild/GOALS.md.>

## Recommendation
<Proceed / Narrow / Drop> - <reason and suggested next slices if proceeding.>
```
