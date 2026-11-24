# 06: Feature map seed (step 5)

**What to build:** herald's first Feature map, one entry per user feature (how a user reaches it, which files make it up, which tests prove it), plus a new check, `feature-map`, that keeps the map honest: it fails when the map points at a file or test that no longer exists, and it reports features with no proving test (gaps) and feature files no entry claims (unmapped files). Choosing which tests to run from the changed files is step 6, not this one.

**Project:** herald-agent, branch `feat/verifier` in `projects/herald-verifier`. The Master merges.

**Role:** Verifier-keeper (built by the Chief with a Haiku subagent)

**Playbook:** feature

**Blocked by:** 05

**Status:** done and accepted by the Master 2026-11-24 (herald `feat/verifier` c4e2bf9, not merged; the Master merges). Approved by the Master 2026-11-24: D1-D5 and P1-P3 yes, layout corrected

**Model hint:** haiku, checked by the Chief

**Copy-from:** `verifier/checks/typecheck.ts` (a short check returning one result). Tests: `verifier/tests/fixture.ts`.

## What herald already has (read 2026-11-24)

- The app is one page with two surfaces, each with its own sidebar (`frontend/src/components/layout/Sidebar.tsx`, the source of truth for the layout; corrected by the Master 2026-11-24):
  - **Management** (5 tabs): Overview, Inbox / WhatsApp, Kanban Board (with 6 smart views: All Active, Review Tray, Due Today, Hot Demo Viewers, Active Replies, Archived & DNC), Leads Table, Call Briefs.
  - **Cockpit** (4 tabs, also keys 1-4): Attention & Velocity, Discovery Engine, Demo Factory, Outreach Automation.
  - **Settings** (6 sections, `⌘,` or the profile menu): Hustle & Blueprint, Discovery Waterfall, Quotas & Safety Caps, MCP & Integrations, Appearance & UI, Operator Profile.
  - Reached from anywhere: Evening Sprint (profile menu), the Autopilot toggle, the command palette (Cmd+K), and modals and drawers (add lead, lead detail, log call, log reply, problem report, assistant).
- Frontend code is grouped by feature already: `frontend/src/features/<feature>/`. Backend routes are in `backend/app/api/v1/routes/`, the logic in `backend/app/services/` and `backend/app/autopilot/`.
- `docs/project-specs.md` is herald's own feature ledger, but its layout is out of date (it predates the two surfaces); use it for which files make up a feature, and the Sidebar for how a user reaches it.
- Proving tests today are API-level only: `tests/e2e/tier1_feature_coverage/test_f1..f7_*.py` and `tests/backend/test_*.py`. No test drives a page yet; step 6 adds the first UI journey.

## Decisions for the Master

1. **The map is a JSON file, `verifier/feature-map.json`.** Plain data: Workers and the Chief can read and edit it without running code, and the check reads it with the standard library. (A TypeScript file would get typechecking but is harder for a Worker to edit safely.)
2. **Each entry:** `id` (surface-prefixed, e.g. `management.board`, `cockpit.discovery`), `name`, `reach` (every way a user gets there, one per line, e.g. "Management sidebar → Kanban Board", "Cmd+K → Board"), `files` (files or folders; a folder claims everything inside it), `proof` (pytest ids such as `tests/e2e/tier1_feature_coverage/test_f2_leads_and_channels.py::test_leads_list_returns_active_clinics`; empty means a gap). No glob patterns, so no extra library is needed. Proposed additions taken from pstack's feature map (P1-P3 below).
3. **The seed is written by the Haiku subagent from the Sidebar, the code and `docs/project-specs.md`, then checked by the Chief line by line.** About 16 entries: one per sidebar tab (5 Management, 4 Cockpit), Settings as one entry with its 6 sections as sub-features, Evening Sprint, and the reached-from-anywhere pieces (command palette, add lead, lead detail, assistant, Autopilot toggle). Proof is filled only where an existing test really checks that feature; a guess is worse than a gap.
4. **What fails and what is only reported:**
   - **Fail (exit 1):** the map does not parse, an entry is missing a field, two entries share an `id`, a listed file or folder does not exist, or a proof test's file or test function does not exist. A Worker's rename or delete can cause these, so the Worker must fix the map.
   - **Reported, not a fail:** gaps (no proof) and unmapped files. The seed starts with many gaps (no UI journeys yet) and failing on them would block every Ticket. Making unmapped files a fail is a later choice for you once the map is complete.
5. **Unmapped means:** a file under `frontend/src/features/`, `backend/app/api/v1/routes/`, `backend/app/services/` or `backend/app/autopilot/` that no entry claims. Shared code (`components/ui`, `api/client.ts`, `core`, `db`) is not counted; it belongs to every feature, and step 6 decides what a change there runs.

## Taken from pstack `create-verification-skill` (approved)

- **P1 Sub-features:** each entry lists short sub-feature ids with one line each (`board.smart-views`, `board.drag-stage`), so a proof can say exactly which part it covered and a gap can be that precise too.
- **P2 Handles and end state:** each entry names the stable handles a journey should use (aria-labels such as "Kanban Board", "Toggle Autopilot") and the visible end state that proves it works ("the lead's card shows in the new column after reload"). Step 6's journeys are written from these, so they drive the app the way a user does instead of guessing selectors.
- **P3 Gotchas:** each entry may list traps (e.g. Cockpit keys 1-4 mean something else inside Outreach). A missing precondition goes here too; a journey is never weakened to pass.
- **Kept from pstack, already in the plan:** every way in is listed, and a proof through one way does not count for the others; the map is the maintained source, kept honest by a check, not by memory.
- **Not taken:** pstack keeps code files out of its map. Ours keeps them, because step 6 picks tests by which files changed.

## Seam

`./verify` run as a program on a fixture copy (as tickets 01-05). The fixture gets a small fake map and a few fake feature files and test files the test controls.
- Catches: each fail rule in D4, the pass case, gaps and unmapped files listed but not failing, the Evidence files, a folder entry claiming the files inside it.
- Misses: whether the seed's entries are true to herald (which files really make up a feature, whether a proof test really proves it). The Chief's line-by-line check and proof 1 cover that.

## Locked checks (exact)

1. `feature-map` passes when the map parses and every entry is well formed:
   - `id` and `name` non-empty strings; all `id`s unique.
   - `reach`: at least one non-empty string (every way in).
   - `files`: at least one path, each existing (file or folder).
   - `subFeatures`: at least one `{ "id", "what" }`, ids unique across the whole map (P1).
   - `handles`: a list of strings (may be empty); `endState`: a non-empty string (P2).
   - `gotchas`: a list of strings (may be empty) (P3).
   - `proof`: a list (may be empty) of `{ "test", "covers" }`. `test` is a pytest id whose file exists and, when it names a function (`::name`), that file defines `def name(` or `async def name(`. `covers` lists at least one of this entry's own sub-feature ids.
2. Any break of rule 1 fails it (exit 1) and the message names the entry `id` and the bad path, test or field. All breaks are listed, not only the first.
3. A gap is a sub-feature no proof covers. Gaps and unmapped files never change the status; the check's output lists them under "Gaps" (by sub-feature id) and "Unmapped" with counts.
4. A missing `verifier/feature-map.json` is a fail (exit 1), not could-not-run: the map is part of herald and a Worker could have deleted it.
5. Evidence: `feature-map.log` with the full report (each feature, its proof count, then gaps and unmapped files).
6. The check runs no program and starts no server; it only reads files. It runs in under 2 seconds on herald.

## Acceptance criteria

- [x] `verifier/feature-map.json` seeded for herald; `verifier/checks/feature-map.ts`, found automatically.
- [x] README updated: what the map is, the entry fields, how to add a feature, what fails and what is only reported.
- [x] Every locked check has a Seam test; no file over 300 lines.

## Proof (the Chief runs it)

1. Clean worktree: `./verify` exit 0 with `feature-map: pass`; the Chief reads `feature-map.log` and checks every entry against the code, and shows the Master the list of gaps and unmapped files.
2. A file the map names directly renamed (e.g. `frontend/src/features/modals/LogCallModal.tsx`): exit 1, `feature-map` names `management.calls` and the missing path; rename undone. (Corrected: the first version renamed `KanbanColumn.tsx`, which sits inside a folder the map claims whole, so it is no break.)
3. A proof test function renamed: exit 1, naming the entry and the test id; rename undone.

## Out of scope

Choosing which tests to run from changed files (step 6); writing UI journeys (step 6); making unmapped files a fail; changing herald's own code or `docs/project-specs.md`.

## Comments

- **Built** by Haiku subagents, checked by the Chief: the check test-first (`verifier/checks/feature-map.ts` with `feature-map.ts`, `feature-entry.ts`, `feature-proof.ts`, `feature-shape.ts`, `feature-fs.ts`, `feature-coverage.ts`, `pytest-id.ts`), and the seed map written from the Sidebar and code at the same time. Top level: `{ "features": [...] }`.
- **The seed:** 16 entries, 56 sub-features, 30 covered by a proof, 26 gaps. Ids are `<surface>.<feature>` with surfaces `management`, `cockpit`, `settings` (one entry) and `global` (reached from anywhere). The Chief checked the claims in the code: the Settings page (`HustleSettingsView`) can never be shown (nothing sets that tab), and nothing opens the problem report modal. Unmapped: `routes/health.py` and `services/health_service.py` (app status, not a feature).
- **One mistake in this Ticket, found by proof 2:** see the corrected proof 2. A folder claim covers renames inside it; the typecheck catches those instead.
- **Review fixes (test-first), 9 findings:** a proof's function must be a real `def`/`async def` line (a commented one or one in another class no longer counts; `Class::func`, class ids and `[param]` ids handled); an unreadable map, folder or proof file is a break instead of crashing the whole run (exit 2); breaks listed first, so a fail's shown lines include them; breaks name the item (`files[2]`); paths outside herald are breaks; Seam tests for every locked rule. 82 Verifier tests pass.
- **Proofs** (after the fixes): clean worktree exit 0, `feature-map: pass (26 gaps, 2 unmapped)`, the check itself in about 30 ms; a renamed `LogCallModal.tsx` and a renamed proof function together: exit 1, both breaks listed, each naming its entry.
- **Seen for later:** 5 proofs are tests still on the known-failures list after `fix/e2e-seed` (they need a real AI model), so today they count as proof without passing. Counting a known-failing proof as a gap is a choice for the Master.
