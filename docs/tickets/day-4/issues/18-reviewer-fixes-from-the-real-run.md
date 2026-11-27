# 18: Reviewer fixes from the real run

**What to build:** the Reviewer works with real Hydrogen. The Chief's real agy check of 2026-11-27 (PROOF-03, a one-run exception with the session bus open, reverted right after) showed the Worker side working inside the Day 4 Box: agy ran in its own PID namespace with the home folders hidden, ran guild's hooks, committed in the Ticket's copy (two commits), the Gate and the Verifier passed, and the Builder wrote a PR summary and FOUND section. Then the Reviewer on `gemini-4-hydrogen-medium` was Blocked "its output was not readable", for two reasons:
1. **The Stop hook blocks the Reviewer.** The Reviewer may touch no files, and the Stop hook's scope check compares the copy's changes from the base (the Builder's) against the Reviewer's allowed files, so it refuses every stop. Hydrogen looped about ten times saying it cannot revert the Builder's changes. A Reviewer's stop must be judged only on what the Reviewer itself changed (nothing is allowed; anything it changed fails), never on the Builder's diff.
2. **Hydrogen did not use the fixed format.** It wrote bullet headings (`- **Must-fix**: none (pass).`, `- **Suggestions**:`) and left out MERGE DANGER and CHECK IDEAS. The prompt and Role must make the exact format unmissable (for example the Runner gives the Reviewer a template to fill), and the parser may accept the bullet-heading style Hydrogen used, while still requiring every section and staying fence-proof (ticket 09).

Use the real log in the Comments of this ticket as a test fixture (with paths replaced).

**Blocked by:** 09

**Status:** ready-for-human (built, reviewed, proved by PROOF-05; `npm test` runs with the push)

**Model hint:** sonnet, checked by the Chief; the Chief reruns the real agy check after it (once ticket 17 lets agy log in without the session bus)

**Copy-from:** `guild/src/hook/stop.ts` and the Gate's stop check, `guild/src/review-output.ts`, `guild/src/runner-review.ts`, `roles/reviewer.md`, `adapters/agy/worker.ts` (the Reviewer prompt).

**Seam:** hook JSON into the Stop Rail for the Reviewer Role with a copy that holds the Builder's changes; `guild run` with the stub Reviewer replaying Hydrogen's real output. Catches: a Reviewer stop refused for the Builder's diff, the real Hydrogen shape unreadable, a missing MERGE DANGER accepted. Misses: other models' formats (the retro).

- [x] A Reviewer's stop is allowed when it changed nothing, even though the copy holds the Builder's diff; a Reviewer that did change a file is refused
- [x] The real PROOF-03 output, replayed through the stub, is readable once it includes MERGE DANGER, and is still unreadable without it
- [x] The Reviewer is given the exact format in a way a model copies (a template), and the prompt says plainly to end with it
- [x] Ticket 09's fence-proof and one-review-only rules still hold
- [ ] `npm test` passes

## Comments

**Real Reviewer output, PROOF-03 (2026-11-27), first block, repeated about ten times with a different "blocked by the Stop hook" sentence after each:**

    - **Must-fix**: none (pass).
    - **Suggestions**:
      - `src/greet.sh`, line 3: extra trailing blank line added at the end of the file; remove it to keep the file tidy.
      - `tests/test_greet.sh`, line 2: `out="$(./src/greet.sh)"` ignores the exit status of `./src/greet.sh` and strips trailing newlines; consider checking the exit code as well (e.g. `out="$(./src/greet.sh)" || exit 1`).
    I am blocked by the Stop hook: I did not modify src/greet.sh or tests/test_greet.sh (those are the Builder's changes from diff.patch), and as a read-only Reviewer I am not permitted to run commands or modify/checkout files in the worktree.

Run facts: Worker on `gemini-3.8-flash-low`, 1 Attempt, 15 turns, 146 s including the review; Verifier exit 0; nothing outside the Box changed (agy's projects folder and the home folder listing identical before and after); the one-run code change was reverted and `git status` was clean.

**Real agy check PROOF-05 (2026-11-27, after tickets 17 and 18):** held, with a readable review. Builder on `gemini-3.8-flash-low`: 1 Attempt, 15 turns, Verifier exit 0. Reviewer on `gemini-4-hydrogen-medium`: 7 turns, never refused at stop (PROOF-03 looped about ten times), filled the output template exactly (must-fix none, one suggestion, MERGE DANGER two-way, check ideas none). Both logged in from the Guild login file, read-only, with `/run/user/<uid>` hidden (no keyring, no session bus), each in its own PID namespace; no `Waiting for authentication` line. A slice of the real token was searched for in the run's records, Evidence, the outcomes and the Ticket's copy: not found. 135 s from start to held. (The test Project was rebuilt in a scratch folder: the earlier one had been cleared.)
