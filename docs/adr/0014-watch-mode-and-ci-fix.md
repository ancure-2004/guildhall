# Zero-token Watch mode and bounded CI-fix loop in the Runner

Today `guild run` exits whenever no queued Ticket is runnable and stops watching a Ticket once its PR opens, forcing the Master to manually queue dependent child Tickets after every merge and diagnose failing GitHub CI by hand. We decided to add `blocked-by:` Ticket dependencies, an always-on `guild run --watch` poll loop inside the Runner, and a bounded CI-fix loop that reuses each Ready Ticket's existing `guild/<ticket>` branch and tracks per-PR state by commit SHA in `$GUILD_STATE/ci-watch.json`.

## Considered Options

- **Keep an LLM supervisor awake to watch merges and CI**: Rejected because polling GitHub PRs and CI status is purely deterministic; spending zero tokens on coordination preserves ADR 0003.
- **Open a new Follow-up PR for each CI failure**: Rejected because duplicate PRs fragment review and force the Master to close stale ones; pushing back to `guild/<ticket>` updates the existing PR in place after passing the full Gate and Reviewer.
- **Auto-exit `--watch` when 0 queued Tickets and 0 Ready PRs remain**: Rejected because the Master plans to run the Runner continuously (including on an always-on machine) and queue new Tickets at any time; staying awake until `Ctrl-C` / `SIGTERM` makes `--watch` predictable.
- **Wait for `main`'s post-merge CI before starting unblocked dependents**: Rejected because the merged PR already passed CI before merge and the dependent Ticket will run its own Gate and PR CI; starting immediately on fresh `origin/main` removes dead wait time.
- **Fail-fast as soon as the first CI job fails**: Rejected because multi-job workflows (such as Linux + macOS) would waste a CI-fix cycle fixing only the first failure; waiting until all checks finish gives the Worker every failing log in one cycle.

## Consequences

- `Waiting` is kept distinct from `Blocked` in `GLOSSARY.md` and UI output (`guild today`, `guild board`): a Waiting Ticket stays `queued` even if its blocker becomes `Blocked` or closes without merging, and unblocks automatically once all blockers land.
- `blocked-by:` and `continues:` are mutually exclusive so every Ticket has one unambiguous starting branch.
- When `blocked-by:` has unmerged blockers, missing `## Follow the pattern in` files on `origin/main` downgrade from an add-time refusal to a warning so dependent chains can be queued up front.
- All new GitHub queries live in `guild/src/delivery/gh.ts` (`gh-door`), and CI-fix cycles share the normal `workers` pool, local Attempt budget, full Gate (`red-on-base` + `./verify`), and Reviewer before pushing.
- Deduplicating green notifications and CI-fix triggers by `headRefOid` in `$GUILD_STATE/ci-watch.json` prevents duplicate alerts or retry storms across restarts.
