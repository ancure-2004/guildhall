# 10: Verifier proved end to end, herald Card updated (step 8)

**What to do:** one clean proof of the whole herald Verifier as a Worker will meet it, then write down how to use it. No new Verifier code unless a proof fails.

**Project:** herald-agent, branch `fix/e2e-seed` (on top of `feat/verifier`) in a fresh worktree. The Master merges.

**Role:** Chief (proofs and docs); a Haiku subagent only if a proof finds a Verifier fix

**Playbook:** feature

**Blocked by:** 09

**Status:** done 2026-11-25 (herald `fix/e2e-seed` 8f0d7b7 on `feat/verifier` 96da891; the Master merges)

**Model hint:** none (Chief work)

**Copy-from:** none: proofs and docs only.

## Proofs

1. **Fresh worktree** from `fix/e2e-seed`, set up only as the Runner will (backend venv, `frontend/node_modules`, `verifier/node_modules`), Master's herald running on 3000/8000: `./verify` exit 0, then `./verify --full` exit 0 with every check passing; Evidence complete; nothing left running; Master's ports untouched.
2. **A Worker-style change:** a small real edit in one feature's file, committed on a branch: the changed features are exactly that feature, its journeys run, and the run time is recorded.
3. **Each exit code once:** a planted backend test failure (exit 1, named); a planted journey break (exit 1, step named); a refused `.env` (exit 2).
4. **Times:** the fast set and `--full` durations recorded against the 5-minute target.

## Docs

- **herald Card** (`cards/herald.md`, private): how to run the Verifier, the exit codes, where Evidence goes, the setup a worktree needs, the known-failures list and the gaps report.
- **AGENTS.md:** move "Verifier" from the stub list to "Built so far" (the Gate still does not run it until Day 3).
- **Day 2 README:** progress closed; what Day 3 inherits (the Gate runs `./verify`, `VERIFY_BASE` = `GUILD_BASE`, `VERIFY_EVIDENCE_DIR` = `evidence/<ticket>/`).

## Acceptance criteria

- [x] Proofs 1-4 recorded in this Ticket's comments with exit codes and times.
- [x] Card, AGENTS.md and the Day 2 README updated in one commit.

## Out of scope

Merging (the Master's); the Gate running the Verifier (Day 3); new journeys.

## Comments

- **Proof 1, fresh worktree** (`git worktree add --detach` from `fix/e2e-seed`, set up with the venv, `frontend` `npm ci`, `verifier` `npm ci` without a browser download: 52 s). The Master's herald was not running (3000 and 8000 free). `./verify` exit 0 in 2 min 05 s; `./verify --full` exit 0 in 2 min 31 s, every check passing (journeys: `global.palette passed; global.lead-add skipped`; load: 6 fast, 1 slow, the leads list 1.59 s); nothing left running.
- **Found by proof 1:** the venv setup leaves `backend/herald_backend.egg-info/`, which herald's `.gitignore` does not ignore, so the Verifier saw an unclaimed changed file and ran every journey. Saved as a Request; the folder was set aside for proofs 2-3.
- **Proof 2, a Worker-style change** (one committed line in `CommandPaletteModal.tsx`): against `main` it selected `global.lead-add, global.palette` (the whole Verifier branch differs from `main`); with `VERIFY_BASE` = the commit before the change, as the Runner will pass `GUILD_BASE`: `changed files: 1`, `changed features: global.palette`, `journeys: pass (global.palette passed)`, exit 0 in 1 min 37 s.
- **Proof 3, each exit code:** a planted failing backend test and a renamed `Full Leads Table` title together: exit 1, `backend-tests: fail (unlisted failure: test_health.py::test_planted_by_ticket_10 ...)` and `journeys: fail (... › type Full Leads Table and choose it)`; a `backend/.env`: exit 2, `refused: backend/.env exists in this checkout`.
- **Proof 4, times:** fast set 1 min 37 s to 2 min 05 s, `--full` 2 min 31 s, both under the 5-minute target.
- The proof worktree and its local branch were removed afterwards.
