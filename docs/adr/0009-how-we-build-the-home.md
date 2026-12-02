# How we build the Home

Day 3's later tickets were slow. The Chief builds the Home in Claude Code: Haiku subagents build test-first, then the Chief reviews. Most of the lost time went to the pre-commit hook. It ran the whole check (typecheck, lint, all 37 test files one after another, about 5 minutes) on every commit, including commits that changed only docs. Typecheck took under 1 s and lint 8.5 s. The `runner-*` and `rail-*` tests took about 4 of the 5 minutes, because they build throwaway git repos and run the Runner for real.

Builders commit after every small step. With a 5-minute hook, ten commits cost close to an hour. Running test files side by side would cut each run to about 2 minutes. We turned it down: two builders running 3 test files each means 6 heavy test processes on an 8 GB machine. Running only the tests linked to the changed files was also turned down, because it misses tests that break indirectly.

What we do instead:

- **Docs-only commits** run only the privacy check. "Docs" means files under `docs/` and the Markdown files at the top of the repo, except `AGENTS.md` and `CLAUDE.md`, which a Check reads (`checks/size-caps.test.ts`). It does not cover `roles/`, `playbooks/`, `skills/` or `adapters/`, because the code reads those.
- **Every other commit** runs typecheck, lint and the quick tests (every test file except `runner*` and `rail-*`), about 70 s on a quiet machine (measured 2026-11-26; slower when another suite runs alongside). A new test joins whichever set its name puts it in.
- **The full suite** runs before every push: a pre-push hook refuses `git push` unless it passes. Since 2026-11-27 the Master pushes after every two finished tickets, so the full suite runs once per pair, not once per ticket. Commits that have not been pushed exist only on the Master's machine, so a slip between those two points is cheap to undo.
- **Reviews stay as they are.** Each ticket gets the standards review and the spec review, plus a security review when it touches the Box, the Rails or secrets. They did not cost much time, and they caught real problems on Day 3.
- **Models:** builders use Haiku by default. The Chief writes `model: sonnet` into a ticket that is tricky (concurrency, locking, security, the Box). When the Master approves the ticket, that choice is approved too.
- **Parallel builders** run only on tickets whose file lists have nothing in common. Otherwise one waits for the other, because merging overlapping work cost more than waiting. Heavy tickets (many test files, long test runs) also run one at a time, even on separate files. On Day 4, two builders running full suites side by side on 8 GB made every run about 30% slower and pushed a load-sensitive test past its limit, which blocked 6 commits.
- **A ticket that speeds up the build loop goes first, alone,** so the tickets after it get the faster loop. Day 4 built the faster commit loop under the old 6-minute check, and the two small tickets took about 1.5 hours.
- **Builders stop and report when something fails.** They do not start wait loops or retry on their own. The Chief decides what happens next.
- **Ticket size counts files touched.** A ticket that changes dozens of files is not small, even when each change is mechanical.

## Reopened 2026-11-27: the hooks run the tests in shards

By the end of Day 4 the full suite had grown to 514 tests and took about 10-12 minutes in one process, and the quick set about 2.5 minutes. That was past the "about 2 minutes" line above. Most of the new tests were Runner tests that build throwaway git repos and run guild for real. Timing each file showed no single culprit, just a long tail. The tests mostly wait: on process starts, git and clocks. The load average stayed near 2 on 8 cores with one process.

So the hooks now run the test files in shards side by side (`scripts/test-shards.sh`, `TEST_SHARDS`, default 4). The heavy `runner*` and `rail-*` files are dealt round the shards first, then the rest.

| Run | Time | Lowest free memory |
|---|---|---|
| One process | about 11.5 min | |
| 2 shards | 8.5 min | |
| 4 shards | 6 min (358 s, all 514 tests passed) | 3.4 GB |

This is not the 6-process case turned down above. That case was two builders each running test files. These shards run only inside the hooks, and builders still run single files. The one load-sensitive test (runner-parallel's Verifier-holder wait) now waits up to 90 s on the clock instead of 30 s.

Next, not done yet: lint rules for the safe doors (git only through `git-safe.ts`, processes only through the exec and Box modules, `gh` only from the delivery modules). Then the tests those rules make redundant can be removed, and tests that repeat one scenario can be merged. That is a measured ticket the Master approves first.

Reopen this if the full suite passes about 8 minutes on 4 shards, if memory runs short, or if a Runner break gets through to a push.

## Reopened 2026-12-02: move the full suite to GitHub Actions CI

Even on 4 shards, `pre-push` took 6-15 minutes on the Master's laptop and `pre-commit` took 2-5 minutes, stalling work between Tickets.

What we do instead:

- **GitHub Actions CI** runs `typecheck`, `lint`, and sharded `test:full` in the cloud on every `push` to any branch (plus external fork PRs, without duplicating runs on same-repo PRs) and `workflow_dispatch`, with `cancel-in-progress` concurrency and dependency caching. Running on every branch push gives immediate feedback on work-in-progress branches without waiting for a PR to open.
- **Fast local hooks (once CI is green on `main`):** `.githooks/pre-commit` keeps `privacy-check`, `typecheck`, and `lint` (about 10 s) and drops `test:quick`; `.githooks/pre-push` drops `npm run test:full` so `git push` finishes in seconds while CI checks the push in the background.
- **Rails and the Gate stay unchanged:** CI runs after a push, so it cannot replace live per-tool Rails or the local Gate (Box isolation, red-on-base, Verifier Evidence, and Reviewer before a PR opens).
- **Projects:** a `guild` scaffold command writes a thin, self-contained `.github/workflows/ci.yml` into each Project that delegates to `./setup` and `./verify` (works on both private and public personal repos and keeps Project checks inside each Project repo per ADR 0001).
- **Branch protection:** CI starts advisory on `main` for the first few runs, then becomes a required status check before merge.

Reopen this if GitHub Actions flakiness or queue times slow down merges, or if broken quick tests frequently slip into local commits before push.
