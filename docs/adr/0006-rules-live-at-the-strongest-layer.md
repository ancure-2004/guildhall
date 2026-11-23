# Every rule lives at the strongest layer that can hold it, and its failure names the right path

A Worker arrives with one Ticket, a few nearby files and no model of the whole Project. It copies the nearest working pattern, edits the file already open, takes the shortest path that passes, avoids deleting code whose callers it cannot see, and follows the Ticket's wording even when that breaks an invariant. These habits are predictable, so the Home designs for them instead of asking Workers to resist them. Five rules follow:

1. The correct path takes fewer decisions than a shortcut.
2. Forbidden paths fail mechanically.
3. Every durable value has one obvious writer.
4. New work adds its own files rather than branches in shared lists.
5. Exceptions are narrow, explicit, and reviewed as design changes.

A rule can be held at several layers. From strongest to weakest: the code's own shape (a folder that is discovered, a module that is the only writer), static analysis and tests (lint, types, Checks, the Verifier), Rails and the Gate, the Reviewer, Role and Playbook prose, skills, and finally a style guide such as `CODING_STANDARDS.md`. Prose can be skipped; the code's shape cannot. So every rule lives at the strongest layer that can hold it, and the retro asks one question of each rule it finds being broken: can it move up a layer? This generalises the last paragraph of ADR 0005 and the opening line of `CODING_STANDARDS.md`.

When a rule fails, its message names the supported owner or path ("write state through its owner module", "only a Check-maker Ticket may change it"), never only what was wrong. A Worker that is told the right path takes it; one that is only told no routes around it, which ADR 0005 forbids but cannot always catch.

Comments follow the same logic. A Worker trusts a comment over the code under it, and comments go stale, so the only comment allowed is a `/** */` doc comment directly above the code it explains. A longer reason lives in an ADR or `adapters/agy/FACTS.md`, and the doc comment points there. Lint checks a comment's position, never its words, and inline disable comments do nothing, so every exception lives in `eslint.config.js`.

We rejected keeping these rules as prose in `AGENTS.md` and the Roles: every always-loaded line costs on every turn, and prose is the layer Workers skip first.
