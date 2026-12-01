# Playbook: bug-fix

Reproduce first, then fix. Every line you ship must trace back to something you saw the code do.
Steps marked **Enforced** are checked by the Gate or a Rail; skipping them fails the Ticket.

1. Reproduce the bug yourself through a Seam the Ticket names. Narrow conditions or add temporary logging until it fires. Never fix what you have not seen fail.
2. Turn the repro into a failing Seam test of observable behaviour, shaped like the Ticket's Copy-from file, and commit (and push on cloud) before any fix.
3. **Enforced (Gate):** that test fails on the base commit and passes on your branch (red-on-base).
4. Find the root cause by elimination: list candidate causes and run the check that rules out the most each round. Inspect real state; never guess.
5. Make the smallest root-cause fix that evidence justifies. Leave out speculative changes and revert any dead-end edits.
6. Run only typecheck and the single repro test file as you go. Never run the full suite or `./verify` mid-build; the Gate runs it.
7. **Enforced (Rail):** edits stay inside your Role's allowed files; each edited file is linted as you go.
8. **Enforced (Gate):** no lint suppressions and no lint-config changes to quiet the bug.
9. Commit the fix on top of the failing test (and push on cloud) so history shows red then green. Commit at once when a turn warning appears.
10. **Enforced (Rail, Gate):** finish when green. The Gate reruns the Verifier and Seam tests itself; your own run is not Evidence.

**Final message:** what was broken, root cause, fix, pasted failing-then-passing repro output, a **PR summary** section (diff sketch, call tree, file tree, or pseudocode), and a **FOUND (not fixed)** section (`- ` lines, or `- none`). Name files from the repo root (`src/x.ts`), never `file://` links or absolute paths.
