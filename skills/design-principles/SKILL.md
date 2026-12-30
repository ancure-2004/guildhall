---
name: design-principles
description: Create, refine, or apply a project's durable engineering principles in .guild/PRINCIPLES.md so decisions stay consistent without repeating rules in prose. Use when establishing project principles, resolving a design tradeoff, or turning a recurring mistake into a durable principle or mechanical check.
---

# Design Principles

Maintain `.guild/PRINCIPLES.md` inside the project repo so Coordinators, Workers, and contributors share the same decision bar.

## When to run

- Onboarding a new project or initializing its `.guild/` brain.
- Resolving a recurring design debate or ambiguous tradeoff.
- After a mistake reveals a missing principle that prose alone did not prevent.

## Process

1. **Read context first:** Read existing `.guild/PRINCIPLES.md`, `.guild/GOALS.md`, and `AGENTS.md`.
2. **Keep principles sharp and falsifiable:** Write short, opinionated statements with a real tradeoff (a principle nobody could reasonably disagree with is noise).
3. **Prefer code over prose:** Apply the Inverted Correction Pyramid ("Corrections as Code"). Whenever a principle can be enforced mechanically (lint rule, type constraint, or `./verify` check), propose adding that check rather than expanding prose.
4. **Stay small:** Keep the list to roughly 5-10 load-bearing principles, each with a 1-2 line rationale and the concrete tradeoff it makes.
5. **Keep public and private separate:** Never put private notes, client names, or secrets in `.guild/PRINCIPLES.md`. Those belong in private Home `state/projects/<project>/`.

## Output format

Update `.guild/PRINCIPLES.md` with concise Markdown sections:

```markdown
# Principles

## <Short principle title>
<1-2 lines stating the rule and the tradeoff it chooses.>
```

Then report a short summary of any principles added or updated, plus any mechanical checks worth adding to enforce them.
