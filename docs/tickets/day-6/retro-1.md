# Retro 1 (2026-11-27, the Chief)

Read: `guild stats --all`, `state/outcomes.jsonl`, every `review.json`, ticket 13's Comments, Day 5's results, herald's open Requests, and herald `origin/main` (663251a). The data is thin: 6 Runner Tickets (2 herald Landed), plus 5 herald PRs (#17-#20) worked by hand-driven cloud agents that never reached the outcome log.

## Numbers

| | Landed | Avg turns | Avg Attempts | Blocked | Must-fix |
|---|---|---|---|---|---|
| herald (Runner) | 2 | 21.5 | 1.0 | 1 of 3 (a Gate bug, since fixed) | 0 |
| proof | 0 | - | - | 3 of 3 (Home bugs, since fixed) | 0 |

- **Budgets stay** (40/80 turns, 3 Attempts): the largest real Attempt used 33 turns, most of them rerunning `./verify`, which `VERIFY_JOURNEYS` now narrows.
- **No Worker failed for its own reasons yet.** Every Blocked Ticket was the Home's machinery, so the Gate is earning its place, and the Workers are not yet proven at volume.
- **Gap:** Day 5's cloud Tickets have no outcome lines. Cloud Workers must go through the Runner so `guild stats` sees them.
- **The concurrency suggestion (story 69)** waits: too few Tickets to judge.

## Repeated mistakes, and the Check each should become

The Chief's local check and review of the Day 5 cloud branches caught these. Each one was caught late, by a reviewer reading a diff; Tan's order says to catch it with a Check instead.

| # | Mistake (where it was seen) | Check for herald | Layer |
|---|---|---|---|
| 1 | A test passed only where agy was not installed (H-14); tests call the real agy CLI (Request) | Tests may not start outside programs: a test-time guard that fails any subprocess call to a non-allow-listed binary | test harness |
| 2 | A write-on-read moved to the wrong endpoint (H-15) | A GET route may not write: a lint rule (ast-grep) on route handlers, plus a Verifier step that snapshots the DB around every GET | lint + Verifier |
| 3 | A list speed-up would have blanked the UI (H-15) | The frontend's API types come from the backend's schema, so a changed response shape fails typecheck | types |
| 4 | A lint step passed when its tool was missing (H-18) | Every check fails closed: a missing tool exits 2. herald's `checks/lint` now does; make it a rule for every `checks/*` script, with a test | Check |
| 5 | A safety test used a status the app never sets (H-17) | Statuses come from the enum only: a lint rule against raw status strings in tests and app code | lint |
| 6 | Tests write to the live database; tests change tracked files (Requests) | Tests run against a throwaway database only, and a check that changes tracked files fails, not warns (the spec's open question, decided: fail) | test harness + Verifier |
| 7 | Hard deletes break the immutability rule (Request) | Already a Check with a shrink-only allowed list of 9; Builder Tickets shrink it | clean-up |
| 8 | Cloud setup differed from the laptop: `./setup` not executable, two dependency lists, Python unpinned (Requests, H-14) | One dependency list, a pinned Python, and a check that `./setup` and `./verify` are executable. **Cloud Workers need this first** | setup |

Watch, not yet a Check (seen once): an unscoped Playwright locator (`.last()` on a page-wide match); a trailing blank line.

## Found on herald's GitHub, urgent for Cloud Workers

- **herald is public, and `main` is not protected.** The Antigravity app can push, so a Cloud Worker told to push `guild/<ticket>` could push `main` instead. Branch protection (PRs only, no force-push) comes before any Cloud Worker Ticket.
- **No CI and no CODEOWNERS.** Fine while the Gate runs on the laptop; needed before the Gate moves to GitHub Actions.
- **The Master's herald copy is behind** `origin/main` (at #16, origin at #20). The Runner fetches `origin`, so Tickets are unaffected; pull when convenient.

## What herald already guards (the dish so far)

Per-file lint through `checks/lint` (ruff, eslint, fails closed when eslint is missing); an immutability lint with a shrink-only allowed list (9); eslint's own suppressions file with per-file counts; the Feature map and its tests; 22 known failures in the Verifier, each tied to a Request.

## Retro 1b: Matt Pocock's `retro` method (environment, by severity)

Primary sources: the Worker logs of H-13A, H-13A2, H-13B and PROOF-05 (`state/runs/`), `roles/builder.md`, `playbooks/feature.md`, herald's `AGENTS.md` on `origin/main`, and the Home's `AGENTS.md`.

1. **Automated checks: herald has no guardrail off the laptop.** No CI, no pre-commit hook, `main` unprotected, repo public. A Cloud Worker has no Rails, so nothing checks it while it works. Fix: branch protection now; a committed pre-commit hook (`.githooks/`, switched on by `./setup`) that runs `checks/lint` on staged files, so a Cloud Worker's own commits are linted in its VM.
2. **AGENTS.md (herald): the one file every Cloud Worker loads steers the wrong way.** About 69 lines of architecture exposition; its "Key Commands" tell agents to start servers (`./start.sh`, `uvicorn`, `npm run dev`), which the Rail denies locally and nothing stops in the cloud; it never names `./setup`, `./verify`, `VERIFY_JOURNEYS`, `checks/lint` or the Feature map; "72 scenarios" and "Python 3.12+" are stale or unpinned. Fix: navigation pointers only (setup, verify, lint one file, Feature map, glossary), keep the five safety rules (they define `[urgent]`), move the architecture to a doc behind a pointer.
3. **Information access: the Worker could not see the page.** H-13A2 guessed the profile-menu locator 8 times, each guess a full `./verify` run (about 18 min of a 1,322 s Attempt, 33 turns). Fix: a failing journey prints the page's accessibility snapshot (Playwright's aria snapshot) with its error, and a `VERIFY_SNAPSHOT=<route> ./verify` prints it on demand, so the Worker reads real roles and names instead of guessing.
4. **Tool economy: one guess costs a whole Verifier run.** Even with `VERIFY_JOURNEYS`, each loop rebuilds and starts the app. Item 3 removes most loops; measure after.
5. **Global AGENTS.md (the Home's): the Chief's always-loaded file is mostly a changelog.** "Built so far" is about 100 of its lines and grows each Day, costing Claude tokens on every turn. Fix: keep the Chief's steps and a pointer; move "Built so far" to `docs/built.md`.
6. **No-ops: the throughput checkpoint on one-file Tickets.** Every Builder wrote "Shared state: n/a", "Open decisions: None" for single-file work; no script reads it. Fix: the Playbook asks for it only when the Ticket touches more than one part.
7. **Navigation: the Role and Playbook point at the Home's files,** which a Cloud Worker cannot reach. Fix: decided in grilling (Q11): their text goes into the Cloud Worker's prompt.
8. **Coding standards (watch, seen once each):** an unscoped locator with `.last()` (a candidate eslint rule for `verifier/journeys/`), and a trailing blank line (a formatter in `checks/lint`). The Day 5 catches (retro 1, items 1-8) are all mechanical: Checks, not standards.
