# 06: Feature map seed (step 5)

**What to build:** herald's first Feature map, one entry per user feature (how a user reaches it, which files make it up, which tests prove it), plus a new check, `feature-map`, that keeps the map honest: it fails when the map points at a file or test that no longer exists, and it reports features with no proving test (gaps) and feature files no entry claims (unmapped files). Choosing which tests to run from the changed files is step 6, not this one.

**Project:** herald-agent, branch `feat/verifier` in `projects/herald-verifier`. The Master merges.

**Role:** Verifier-keeper (built by the Chief with a Haiku subagent)

**Playbook:** feature

**Blocked by:** 05

**Status:** draft, waiting for the Master's approval of D1-D5, the Seam and the locked checks

**Model hint:** haiku, checked by the Chief

**Copy-from:** `verifier/checks/typecheck.ts` (a short check returning one result). Tests: `verifier/tests/fixture.ts`.

## What herald already has (read 2026-11-24)

- The app is one page (`frontend/src/app/page.tsx`) with eight sidebar tabs: dashboard, inbox, calls, board, table, sprint, autopilot (the Cockpit, with Discovery, Demo Factory and Outreach inside it) and settings. Modals and drawers sit on top: add lead, lead detail, log call, log reply, problem report, command palette (Cmd+K), assistant.
- Frontend code is grouped by feature already: `frontend/src/features/<feature>/`. Backend routes are in `backend/app/api/v1/routes/`, the logic in `backend/app/services/` and `backend/app/autopilot/`.
- `docs/project-specs.md` is herald's own feature ledger: seven sections naming each feature and most of its files. It is the seed's main source.
- Proving tests today are API-level only: `tests/e2e/tier1_feature_coverage/test_f1..f7_*.py` and `tests/backend/test_*.py`. No test drives a page yet; step 6 adds the first UI journey.

## Decisions for the Master

1. **The map is a JSON file, `verifier/feature-map.json`.** Plain data: Workers and the Chief can read and edit it without running code, and the check reads it with the standard library. (A TypeScript file would get typechecking but is harder for a Worker to edit safely.)
2. **Each entry:** `id` (short, e.g. `board`), `name`, `reach` (plain steps a user takes, e.g. "Sidebar → Board"), `files` (files or folders; a folder claims everything inside it), `proof` (pytest ids such as `tests/e2e/tier1_feature_coverage/test_f2_leads_and_channels.py::test_leads_list_returns_active_clinics`; empty means a gap). No glob patterns, so no extra library is needed.
3. **The seed is written by the Haiku subagent from `docs/project-specs.md` and the code, then checked by the Chief line by line.** About 18 entries: the eight tabs, the three Cockpit sub-tabs, the modals and drawers worth their own entry, theme, and the backend-only pieces a user still reaches (the MCP server, tracking links). Proof is filled only where an existing test really checks that feature; a guess is worse than a gap.
4. **What fails and what is only reported:**
   - **Fail (exit 1):** the map does not parse, an entry is missing a field, two entries share an `id`, a listed file or folder does not exist, or a proof test's file or test function does not exist. A Worker's rename or delete can cause these, so the Worker must fix the map.
   - **Reported, not a fail:** gaps (no proof) and unmapped files. The seed starts with many gaps (no UI journeys yet) and failing on them would block every Ticket. Making unmapped files a fail is a later choice for you once the map is complete.
5. **Unmapped means:** a file under `frontend/src/features/`, `backend/app/api/v1/routes/`, `backend/app/services/` or `backend/app/autopilot/` that no entry claims. Shared code (`components/ui`, `api/client.ts`, `core`, `db`) is not counted; it belongs to every feature, and step 6 decides what a change there runs.

## Seam

`./verify` run as a program on a fixture copy (as tickets 01-05). The fixture gets a small fake map and a few fake feature files and test files the test controls.
- Catches: each fail rule in D4, the pass case, gaps and unmapped files listed but not failing, the Evidence files, a folder entry claiming the files inside it.
- Misses: whether the seed's entries are true to herald (which files really make up a feature, whether a proof test really proves it). The Chief's line-by-line check and proof 1 cover that.

## Locked checks (exact)

1. `feature-map` passes when the map parses, every entry has `id`, `name`, `reach` (non-empty), `files` (at least one) and `proof` (a list, may be empty), all `id`s are unique, every `files` path exists, and every `proof` id's file exists and, when it names a function (`::name`), that file defines `def name(` (or `async def name(`).
2. Any break of rule 1 fails it (exit 1) and the message names the entry `id` and the bad path, test or field. All breaks are listed, not only the first.
3. Gaps and unmapped files never change the status; the check's output lists them under "Gaps" and "Unmapped" with counts.
4. A missing `verifier/feature-map.json` is a fail (exit 1), not could-not-run: the map is part of herald and a Worker could have deleted it.
5. Evidence: `feature-map.log` with the full report (each feature, its proof count, then gaps and unmapped files).
6. The check runs no program and starts no server; it only reads files. It runs in under 2 seconds on herald.

## Acceptance criteria

- [ ] `verifier/feature-map.json` seeded for herald; `verifier/checks/feature-map.ts`, found automatically.
- [ ] README updated: what the map is, the entry fields, how to add a feature, what fails and what is only reported.
- [ ] Every locked check has a Seam test; no file over 300 lines.

## Proof (the Chief runs it)

1. Clean worktree: `./verify` exit 0 with `feature-map: pass`; the Chief reads `feature-map.log` and checks every entry against the code, and shows the Master the list of gaps and unmapped files.
2. A feature file renamed in the worktree (e.g. `KanbanColumn.tsx`): exit 1, `feature-map` names `board` and the missing path; rename undone.
3. A proof test function renamed: exit 1, naming the entry and the test id; rename undone.

## Out of scope

Choosing which tests to run from changed files (step 6); writing UI journeys (step 6); making unmapped files a fail; changing herald's own code or `docs/project-specs.md`.
