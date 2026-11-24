# 08: First UI journey and changed-feature selection (step 6)

**What to build:** two pieces, built as two slices.
- **A, the first journey:** a script that drives herald in a real browser the way the Master does (click, type, look), on the Verifier's own throwaway copy of herald, and keeps a screenshot as Evidence. A new check, `journeys`, runs it.
- **B, changed-feature selection:** the Verifier works out which files the branch changed and which features of the map they belong to, prints them, and runs only those features' journeys. `./verify --full` runs every journey.

**Project:** herald-agent, branch `feat/verifier` in `projects/herald-verifier` (then `fix/e2e-seed` is moved on top again). The Master merges.

**Role:** Verifier-keeper (built by the Chief with a Haiku subagent)

**Playbook:** feature

**Blocked by:** 06, 07

**Status:** done (herald `feat/verifier` 3099ff3, `fix/e2e-seed` 77c81aa on top; not pushed, not merged). Approved by the Master 2026-11-24 (D1-D8 yes; D4, two launches per run, explained and accepted). D2 changed by the Master: the first journey is Cmd+K navigation, the add-lead journey is parked

**Model hint:** haiku, checked by the Chief

**Copy-from:** `verifier/checks/app-health.ts` (launching herald, waiting for ready, stopping exactly what was started). Journey style: `skills/create-verification-skill/references/feature-map-example/create-note.md` (in the Home). Tests: `verifier/tests/fixture.ts`, `verifier/tests/app-health.test.ts` (fake servers).

## What herald already has (read 2026-11-24)

- **Playwright** is used only by herald's old hand-run probes (`tests/ui_pass/tools/*.mjs`, their own `package.json`). They point at the Master's live app on port 3000 and use the system Google Chrome (`/usr/bin/google-chrome`, installed). No Playwright browsers are downloaded on this machine.
- **The Verifier's app** (ticket 05) starts on free ports with a throwaway database. That database has **no leads**: herald seeds sample leads only when `SEED_SAMPLE_DATA=true`, and the Verifier does not set it.
- **Add New Lead** is reachable from Cmd+K (`+ Add New Lead`) and from Overview (`Add Lead`). Its form has stable placeholders (`e.g. Apex Dental Studio`, `Dr. Sharma`, `+91...`, `Indiranagar, BLR`).
- **`./verify` takes no options today** (it refuses any argument).
- Memory: 8 GB, about 4 GB free with the Master's own work open. Headless Chrome adds about 300-500 MB during a journey.

## Decisions for the Master

1. **Playwright Test, as a dev dependency of `verifier/` only** (`@playwright/test` in `verifier/package.json`). It drives the system Google Chrome (`channel: "chrome"`), so no browser is downloaded. The Verifier's own code stays standard-library-only; the journeys run as a separate program, like pytest.
2. **The first journey: add a lead and see it in the Leads Table** (`global.lead-add`). Cmd+K → `+ Add New Lead` → fill the form → save → open Leads Table → the new clinic's row is there, and still there after a page reload. Why this one: it works on an empty database, it changes data and proves it from a second screen (pstack's rule: a save message alone is not proof), and it covers three gaps at once (`lead.add-form`, `palette.actions`, and a real screen check of `table.list`). The other choice, Kanban drag, needs seed data and dragging is fiddly to script; it can come next.
3. **Where journeys live:** `verifier/journeys/<feature id>.journey.ts`, one file per feature, named after the map's id. A journey proof in the map is written `verifier/journeys/global.lead-add.journey.ts::<test title>`, and the `feature-map` check accepts it (the file exists and has a `test("<title>"`), so the three sub-features stop being gaps.
4. **Launch:** the `journeys` check starts its own herald with ticket 05's launch module and stops it afterwards. That starts herald twice per run (once for `app-health`), about 7-15 s extra. Sharing one launch between checks is a later improvement, not this ticket.
5. **Changed files:** from a base commit to the working tree, uncommitted and new files included. The base is `VERIFY_BASE` when set (the Runner will set it to the Worker's `GUILD_BASE` on Day 3), otherwise where the branch left `main` (`git merge-base HEAD main`). If no base can be found, every feature counts as changed, and the output says so.
6. **Changed features:** a changed file belongs to every feature whose `files` claims it. A changed file that no feature claims (shared code such as `components/ui` or `CRMContext.tsx`, or an unmapped file) means **every** journey runs, since a shared change can break anything. A change only to tests, docs or `verifier/` itself runs no journey.
7. **What runs:** the fast set (plain `./verify`) runs the journeys of changed features; `./verify --full` runs every journey. Every other check runs as today in both modes. (Step 7 adds the load check to `--full`.)
8. **Whose fault:** a journey that fails is a fail (exit 1), showing the step that failed. Missing `@playwright/test` (`verifier/node_modules`) or no Google Chrome is could-not-run (exit 2): a Worker can't fix those.

## Seam

`./verify` run as a program on a fixture copy (as tickets 01-07). The fixture's fake `playwright` is a small Node script the test controls (passes, fails naming a step, or is missing); the fixture is a git repo so a test can commit a base, change files, and set `VERIFY_BASE`.
- Catches: which features count as changed (claimed file, shared file, test-only change, no base), which journeys run in fast and `--full` mode, exit codes, the Evidence paths, the journey proof format in the map.
- Misses: real Chrome driving real herald. The proofs cover it.

## Locked checks (exact)

1. `./verify --full` is accepted; any other argument is refused as today (exit 2).
2. The output and `summary.json` list the changed files and the changed features (or `all features: <reason>`, naming the shared file or the missing base).
3. Fast set: `journeys` runs exactly the journey files of changed features; with none changed it passes with `no changed feature has a journey`. `--full`: every file in `verifier/journeys/`.
4. Each journey runs against the Verifier's own herald (base URL from the launch, never 3000), in headless Chrome, with the clean environment.
5. A journey failure fails `journeys` (exit 1) and the message names the journey and its failing step. No `verifier/node_modules/@playwright/test` or no Google Chrome: could-not-run (exit 2), naming the setup command.
6. Evidence: `journeys/` with Playwright's report, a final screenshot per journey, and a trace for a failed one.
7. Every process the journeys started (herald, Chrome) is stopped, pass or fail, as in ticket 05.
8. The `feature-map` check accepts a journey proof `verifier/journeys/<file>.ts::<title>` when the file exists and contains `test("<title>"` (or `'<title>'`); otherwise a break as for pytest ids.

## Acceptance criteria

- [x] `verifier/journeys/global.lead-add.journey.ts`, `verifier/checks/journeys.ts`, the changed-feature module, `--full`; the map's `global.lead-add`, `global.palette` and `management.table` entries gain the journey proof.
- [x] README: how to write a journey (stable handles from the map, one feature per file, prove from a second view, never weaken a journey to pass), fast set and `--full`, how changed features are chosen, the setup command.
- [x] Every locked check has a Seam test; no file over 300 lines.

## Proof (the Chief runs it)

1. Clean worktree, `./verify --full`: exit 0, `journeys: pass`, the screenshot shows the new clinic in the Leads Table; the Master's own herald on 3000 untouched; no browser or server left running. Gaps fall by 3.
2. A change only to `frontend/src/features/modals/AddLeadModal.tsx` (a harmless comment), plain `./verify`: changed features `global.lead-add`, the journey runs. A change only to `docs/`: no journey runs.
3. A planted break (the Save button's text changed): exit 1, `journeys` names the step that failed; plant removed.

## Out of scope

More journeys (Kanban drag next); sharing one launch between checks; seed data for journeys; the load check (step 7); removing herald's old `tests/ui_pass` probes.

## Comments

- **Built** by Haiku subagents in two slices, checked by the Chief: slice 1 (`--full`, `changed.ts`, `herald.ts` shared launch, `checks/journeys.ts`, journey proofs in the map) against a fake Playwright; slice 2 installed `@playwright/test` (no browser download, system Chrome), put Playwright in its own process group (stopped on timeout, at exit and on Ctrl-C), and wrote the journeys.
- **The first journey found a real herald bug:** the Add New Lead form sends `fit_score`, `fit_reasons`, `intent_score`, which the backend's `LeadCreate` forbids, so every save is a 422 and the form never closes (on `main` too). Saved as Request `rq-adding-a-lead-from-the-app-fails-the-add-e9`. The Master chose a different first journey to keep moving: `global.palette.journey.ts` (Cmd+K → Full Leads Table → Pipeline Kanban Board → Escape), which works on an empty database. The add-lead journey stays, parked with `test.fixme` and the Request id, steps unchanged.
- **One mistake in this Ticket:** proofs 1-3 named the add-lead journey; they were run with the palette journey instead (a change to `CommandPaletteModal.tsx`, a renamed `Full Leads Table` title).
- **Review fixes (test-first), 10 findings:** a skipped journey was reported as "ran" (now read from Playwright's `results.json`: "passed; skipped"); editing a journey file did not run it in the fast set; a rename dropped the old path; journey proofs had to be the entry's own `<id>.journey.ts`, a real running `test(` (not commented, not fixme/skip); launch failures show the server log tail; an empty `VERIFY_CHROME` uses the default; timeouts (a missing element waited 5 minutes; now 30 s per action, 120 s per navigation, 240 s per test). 138 Verifier tests pass.
- **Proofs:** `./verify --full` exit 0, `journeys: pass`, screenshot shows the Kanban board reached through Cmd+K (0 clinics); a change only to `CommandPaletteModal.tsx`: changed features `global.palette`, that journey ran, exit 0; a change only to `docs/`: `changed features: none`, no journey; a renamed `Full Leads Table` title: exit 1, the message names the step `type Full Leads Table and choose it` (it then waited the old 5-minute timeout, fixed above). After the fixes, on `fix/e2e-seed` moved on top: `./verify --full` exit 0, `journeys: pass (global.palette passed; global.lead-add skipped)`, 29 gaps.
- **Other herald findings saved as Requests:** the unreachable Settings page, the problem report modal with no opener, naming mismatches, unused Cockpit files, the outdated `docs/project-specs.md`.
