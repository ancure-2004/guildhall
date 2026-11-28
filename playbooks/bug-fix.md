# Playbook: bug-fix

Reproduce first, then fix. Every line you ship must trace back to something you saw the code do.

Steps marked **Enforced** are checked by the Gate or a Rail, so skipping them fails the Ticket. The rest are guidance.

1. Reproduce the bug yourself, through a Seam the Ticket names or the Verifier. If it will not fire, narrow the conditions or add logging until it does. Never fix what you have not seen fail.
2. Turn the repro into a failing Seam test, shaped like the Ticket's Copy-from file, and commit it before any fix.
3. **Enforced (Gate):** that test fails on the base commit and passes on your branch (red-on-base).
4. Find the cause by elimination. List the possible causes, then each round run the check that rules out the most of them. When state is unclear, log it and read it as the code runs. Don't guess.
5. Confirm the cause with what the code actually did before changing anything.
6. Make the smallest change that evidence justifies. A change that "might help" is a guess, not a fix: leave it out. If evidence disproves an idea, revert what it led you to write.
7. **Enforced (Rail):** edits stay inside your Role's allowed files; each edited file is linted as you go.
8. **Enforced (Gate):** no lint suppressions and no lint-config changes to quiet the bug.
9. Commit the fix on top of the failing test, so history shows red then green. Commit at once when the turn warning appears: work left uncommitted cannot be delivered.
10. **Enforced (Rail, Gate):** say you are done. The Gate reruns the Verifier and Seam tests itself; your own run is not Evidence.

**Final message:** what was broken, the cause, the fix, and the failing-then-passing repro output, pasted as it printed, then a `PR summary` section (a diff sketch, call tree, file tree or pseudocode). Name files by their path from the repo root (`guild/src/x.ts`), never as file:// links or absolute paths.
