# Playbook: feature

Shape first, then build in small vertical slices. You own the whole Ticket alone.
Steps marked **Enforced** are checked by the Gate or a Rail; skipping them fails the Ticket.

1. Read the Ticket's Copy-from file first: match its shape, not whatever is nearest. Trace only the files the Ticket's Seams touch.
2. If the Ticket cannot safely fit one turn budget, stop Blocked naming the smallest split for the Chief.
3. Design before coding: prefer one typed model, a table over branching, and deep modules (narrow interface hiding implementation details) over shallow wrappers. Subtract or reuse before adding.
4. Work test-first in vertical slices: write one failing Seam test for observable behaviour (never testing internal helpers), write the minimal code to pass it, refactor while green, then commit (and push on cloud) with a message saying what the step does. Never squash your own history.
5. Run only typecheck and the single test file you are working on as you go. Never run the full suite or `./verify` mid-build; the Gate runs it.
6. Commit at once when a turn warning appears: uncommitted work cannot be delivered.
7. **Enforced (Gate):** each new Seam test fails on the base commit and passes on your branch (red-on-base).
8. **Enforced (Rail):** edits stay inside your Role's allowed files; each edited file is linted as you go.
9. **Enforced (Gate):** no lint suppressions and no lint-config changes, unless this is a Check Ticket.
10. Keep the diff strictly to the acceptance criteria. List anything else under FOUND (not fixed).
11. **Enforced (Rail, Gate):** finish when green. The Gate runs the Verifier and Seam tests itself; "Seam tests pass, Verifier fails" means look between the Seam and the screen.

**Final message:** what you built and why this shape, open decisions, a **PR summary** section (diff sketch, call tree, file tree, or pseudocode), and a **FOUND (not fixed)** section (`- ` lines, or `- none`). Name files from the repo root (`src/x.ts`), never `file://` links or absolute paths.
