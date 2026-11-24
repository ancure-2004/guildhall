# 10: Verifier proved end to end, herald Card updated (step 8)

**What to do:** one clean proof of the whole herald Verifier as a Worker will meet it, then write down how to use it. No new Verifier code unless a proof fails.

**Project:** herald-agent, branch `fix/e2e-seed` (on top of `feat/verifier`) in a fresh worktree. The Master merges.

**Role:** Chief (proofs and docs); a Haiku subagent only if a proof finds a Verifier fix

**Playbook:** feature

**Blocked by:** 09

**Status:** draft, waiting for the Master's approval

**Model hint:** none (Chief work)

**Copy-from:** none: proofs and docs only.

## Proofs

1. **Fresh worktree** from `fix/e2e-seed`, set up only as the Runner will (backend venv, `frontend/node_modules`, `verifier/node_modules`), Master's herald running on 3000/8000: `./verify` exit 0, then `./verify --full` exit 0 with every check passing; Evidence complete; nothing left running; Master's ports untouched.
2. **A Worker-style change:** a small real edit in one feature's file, committed on a branch: the changed features are exactly that feature, its journeys run, and the run time is recorded.
3. **Each exit code once:** a planted backend test failure (exit 1, named); a planted journey break (exit 1, step named); a refused `.env` (exit 2).
4. **Times:** the fast set and `--full` durations recorded against the 5-minute target.

## Docs

- **herald Card** (`cards/herald.md`, private): how to run the Verifier, the exit codes, where Evidence goes, the setup a worktree needs, the scrubbed-copy refresh, the known-failures list and the gaps report.
- **AGENTS.md:** move "Verifier" from the stub list to "Built so far" (the Gate still does not run it until Day 3).
- **Day 2 README:** progress closed; what Day 3 inherits (the Gate runs `./verify`, `VERIFY_BASE` = `GUILD_BASE`, `VERIFY_EVIDENCE_DIR` = `evidence/<ticket>/`).

## Acceptance criteria

- [ ] Proofs 1-4 recorded in this Ticket's comments with exit codes and times.
- [ ] Card, AGENTS.md and the Day 2 README updated in one commit.

## Out of scope

Merging (the Master's); the Gate running the Verifier (Day 3); new journeys.
