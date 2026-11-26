# 09: The Reviewer step

**What to build:** after the Gate passes a Ticket, the Runner starts a Reviewer Worker on the same worktree: read-only, inside the Box, on the Reviewer model from `guild.config.json` (Hydrogen Medium, approved by the Master 2026-11-26), given the Ticket, the base standards, the Project's coding standards and the diff from the base. It reviews once per Ticket and does not wait in the Verifier queue. The Runner reads its fixed output (ticket 08):
- **No must-fix:** the Ticket passes review; its suggestions, Merge Danger and the Builder's PR summary are saved with the Attempt's records for ticket 10.
- **Must-fix:** a fresh Builder starts on the same worktree, prompted with the Ticket plus the must-fix list, then the whole Gate runs again, then one last review. Must-fix again: the Ticket is Blocked with the findings as its reason.
- **No readable output, or the Reviewer fails to run:** Blocked "the Reviewer could not run".

The Builder's final message gains a "PR summary" section (Matt's smallest-picture rule: a diff sketch, call tree, file tree or pseudocode), which the Builder Role and Playbooks ask for. The outcome log records the Reviewer's must-fix count per round and its model. Until ticket 10, a Ticket that passes review stays held as today.

**Blocked by:** 05, 08, 16

**Status:** done

**Model hint:** sonnet (a second Worker loop in the Runner, with a retry rule), checked by the Chief

**Copy-from:** `guild/src/runner-ticket.ts` (the Attempt loop and how a fresh Builder gets the Gate report), `guild/src/runner-workers.ts` (starting a Worker), `adapters/agy/worker.ts` (the Box and the model), `guild/src/found.ts` (reading a section from a Worker's final message).

**Seam:** `guild run` with the stub Adapter, where the stub Reviewer returns a canned output: a pass, a must-fix then a pass, a must-fix twice, and garbage. Catches: the Reviewer not started after the Gate, started before it, given write access, a must-fix not reaching the fresh Builder, a third review, a missing Block, the wrong model, nothing saved for ticket 10. Misses: real Hydrogen judgment (ticket 13).

- [x] A Gate-passed Ticket gets exactly one Reviewer run, on the configured model, read-only in the Box
- [x] Must-fix starts a fresh Builder with the must-fix list in its prompt; the Gate runs again before the second review
- [x] Must-fix in the second review Blocks the Ticket with the findings; there is never a third review
- [x] Unreadable Reviewer output, or a Reviewer that fails to start, Blocks with "the Reviewer could not run"
- [x] Suggestions, Merge Danger and the PR summary are saved in the Ticket's records
- [x] The outcome line records must-fix counts per review round and the Reviewer's model
- [x] The Builder Role and both Playbooks ask for the PR summary section, within their line caps
- [x] `npm test` passes

## Comments

Done 2026-11-26 (Sonnet builder). The review loop is `guild/src/runner-review.ts` (output parser `review-output.ts`, diff `review-diff.ts`); records are `state/runs/<ticket>/review.json`: `{ticket, model, passed, door, prSummary, rounds: [{round, attempt, mustFix[], suggestions[], mergeDanger{door, blastRadius, couldBreak, safeBecause}, checkIdeas[], turns}]}`. The outcome line gains `reviewer` and `reviewMustFix` (per round). Notes: a must-fix with no Attempt left Blocks with "no Attempt left"; the Ticket door is two-way until ticket 10 adds the header field; the one-writer owner list in `eslint.config.js` was not edited (review files are written through `runner-state.ts`, whose owner description there is now incomplete: a Check-maker ticket should update it). Full `npm test`: 407 tests, 407 pass, 0 fail, 585 s.
