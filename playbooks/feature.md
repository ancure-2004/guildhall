# Playbook: feature

Shape first, then build. You own the whole Ticket alone; nobody reviews your plan before the Gate.

Steps marked **Enforced** are checked by the Gate or a Rail, so skipping them fails the Ticket. The rest are guidance.

1. Read the Ticket's Copy-from file first: new code follows its shape, not whatever is nearest. Then trace the part of the Project the Ticket touches, starting from its Seams. Read only what the work needs.
2. When the Ticket touches more than one part (files in different layers, or more than one Seam), write the throughput checkpoint in your notes, four lines, none dropped (write `n/a: <reason>` when one does not apply):
   - **First steps:** what must exist before anything else can run.
   - **Independent parts:** pieces that touch disjoint files or layers.
   - **Shared state:** data or files more than one part writes.
   - **Smallest safe split:** why this fits one Ticket. If it does not, finish Blocked with the checkpoint as your diagnosis; the Chief splits it.
3. Choose the data shape before writing logic: one typed model, a table over branching, a state machine over scattered flags.
4. Build in small units, first steps first. Write each unit's Seam test, make it pass, commit with a message saying what the step does, then the next. Never squash your own history. Commit at once when the turn warning appears: work left uncommitted cannot be delivered.
5. **Enforced (Gate):** each new Seam test fails on the base commit and passes on your branch.
6. **Enforced (Rail):** edits stay inside your Role's allowed files; each edited file is linted as you go.
7. **Enforced (Gate):** no lint suppressions and no lint-config changes, unless this is a Check Ticket.
8. Keep the diff to the acceptance criteria. Note anything else for the Chief.
9. **Enforced (Rail, Gate):** say you are done. The Gate runs the Verifier and Seam tests itself; "Seam tests pass, Verifier fails" means look between the Seam and the screen.

**Final message:** what you built, the data shape you chose and why, the throughput checkpoint if you wrote one, open decisions, then a `PR summary` section (a diff sketch, call tree, file tree or pseudocode). Name files by their path from the repo root (`guild/src/x.ts`), never as file:// links or absolute paths.
