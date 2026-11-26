# 08: Base standards and the Reviewer Role

**What to build:** the text the Reviewer judges with. The Chief writes the Home's base standards: about 30 lines of general rules every Project's Reviewer reads before the Project's own coding standards. They hold Matt Pocock's code-smell list (from his `code-review` skill) and pstack's principle ideas (fix root causes, test behaviour not implementation, subtract before you add, minimize reader load), plus no secrets or private data in public code. The Reviewer Role is rewritten around two separate verdicts in one pass, Spec (does the diff do what the Ticket asked and nothing more, and does the Builder's PR summary match the diff) and Standards (base plus the Project's), with each finding tagged Spec or Standards, and it adds Merge Danger: blast radius in one word, what could break, the one fact the change is safe because of, and the door, which it may only make stricter. **The Master approves both texts before ticket 09 starts.** A size cap Check covers the base standards file like the Roles.

**Blocked by:** None (can start immediately)

**Status:** ready-for-human

**Model hint:** none: the Chief writes it, the Master approves it

**Copy-from:** `roles/reviewer.md` (today's Reviewer), `CODING_STANDARDS.md` (how the Home's own standards read), `checks/size-caps.test.ts` (the caps).

**Seam:** `checks/size-caps.test.ts`. Catches: a base standards file or Reviewer Role over its cap. Misses: whether the rules are good (the Master's approval, then the retro).

- [ ] The base standards file exists in the Home, about 30 lines, under a new size cap in `checks/size-caps.test.ts`
- [ ] `roles/reviewer.md` asks for Spec and Standards verdicts in one pass, tags each finding, checks the PR summary, and outputs Merge Danger, within its 30-line cap
- [ ] The Reviewer's output format is fixed and written in the Role, so ticket 09 can parse it
- [ ] `GLOSSARY.md` has the new terms the texts introduce (base standards, door, blast radius) if they are new
- [ ] The Master has approved both texts (noted in the Comments with the date)
- [ ] `npm test` passes
