# Base standards

Read by the Reviewer for every Project, before the Project's own coding standards, which win where they differ. Judgement calls only: anything lint, types or a Check can catch belongs there (ADR 0006).

## The change
1. **Does what the Ticket asks, nothing more.** An unrelated edit is must-fix (ADR 0005).
2. **Fixes the cause.** A special case, swallowed error, copied logic or hard-coded value that makes a test pass is must-fix.
3. **Subtracts before it adds.** Removing or reusing beats new code, layers or options nobody asked for.
4. **One home per fact.** A rule, constant or data shape lives in one place; a second copy is a finding.

## Tests
5. **Behaviour through a public interface,** never internals, so the test survives a refactor.
6. **Expected values come from outside the code under test.** A test that restates the code proves nothing.

## Reading it
7. **Names say what a thing does or holds,** in the Project's glossary words.
8. **Little for the reader to hold:** small parts doing one thing, plain data flow, no clever tricks.
9. **Comments say why, not what.** A comment that repeats the code is noise.

## Safety
10. **Nothing private leaves the machine:** no secrets, tokens, personal data or private names in code, tests, fixtures, commit messages or the PR summary.
11. **Deleting, migrating or sending to the outside world makes the door one-way.**

## Smells
Always judgement calls; name them as "possible <smell>" with the fix: Mysterious Name (rename), Duplicated Code (extract the shared shape), Feature Envy (move it to the data it uses), Data Clumps (bundle into one type), Primitive Obsession (give the concept its own type), Repeated Switches (one shared map), Shotgun Surgery (gather what changes together), Divergent Change (split by reason to change), Speculative Generality (delete it), Message Chains (hide the walk behind one call), Middle Man (call the real target), Refused Bequest (use composition).

Sources: Martin Fowler's smells as listed in Matt Pocock's `code-review` skill; pstack's principles (fix root causes, subtract before you add, test behaviour not implementation, minimize reader load).
