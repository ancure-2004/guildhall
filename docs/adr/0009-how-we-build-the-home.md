# How we build the Home

Day 3's later tickets were slow. The Chief builds the Home in Claude Code: Haiku subagents build test-first, then the Chief reviews. Most of the lost time went to the pre-commit hook. It ran the whole check (typecheck, lint, all 37 test files one after another, about 5 minutes) on every commit, including commits that changed only docs. Typecheck took under 1 s and lint 8.5 s. The `runner-*` and `rail-*` tests took about 4 of the 5 minutes, because they build throwaway git repos and run the Runner for real.

Builders commit after every small step. With a 5-minute hook, ten commits cost close to an hour. Running test files side by side would cut each run to about 2 minutes. We turned it down: two builders running 3 test files each means 6 heavy test processes on an 8 GB machine. Running only the tests linked to the changed files was also turned down, because it misses tests that break indirectly.

What we do instead:

- **Docs-only commits** run only the privacy check. "Docs" means files under `docs/` and the Markdown files at the top of the repo, except `AGENTS.md` and `CLAUDE.md`, which a Check reads (`checks/size-caps.test.ts`). It does not cover `roles/`, `playbooks/`, `skills/` or `adapters/`, because the code reads those.
- **Every other commit** runs typecheck, lint and the quick tests (every test file except `runner*` and `rail-*`), about 70 s on a quiet machine (measured 2026-11-26; slower when another suite runs alongside). A new test joins whichever set its name puts it in.
- **The full suite** runs once when a ticket is finished, before the Chief reviews it. A pre-push hook also refuses `git push` unless the full suite passes. Commits that have not been pushed exist only on the Master's machine, so a slip between those two points is cheap to undo.
- **Reviews stay as they are.** Each ticket gets the standards review and the spec review, plus a security review when it touches the Box, the Rails or secrets. They did not cost much time, and they caught real problems on Day 3.
- **Models:** builders use Haiku by default. The Chief writes `model: sonnet` into a ticket that is tricky (concurrency, locking, security, the Box). When the Master approves the ticket, that choice is approved too.
- **Parallel builders** run only on tickets whose file lists have nothing in common. Otherwise one waits for the other, because merging overlapping work cost more than waiting. Heavy tickets (many test files, long test runs) also run one at a time, even on separate files. On Day 4, two builders running full suites side by side on 8 GB made every run about 30% slower and pushed a load-sensitive test past its limit, which blocked 6 commits.
- **A ticket that speeds up the build loop goes first, alone,** so the tickets after it get the faster loop. Day 4 built the faster commit loop under the old 6-minute check, and the two small tickets took about 1.5 hours.
- **Builders stop and report when something fails.** They do not start wait loops or retry on their own. The Chief decides what happens next.
- **Ticket size counts files touched.** A ticket that changes dozens of files is not small, even when each change is mechanical.

Reopen this if the quick set grows past about 2 minutes, or if a Runner break gets through to a push.
