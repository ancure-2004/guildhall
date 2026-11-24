# 16: Lint before the Worker stops

**What to build:** lint findings are never dropped unseen. Before this, `guild hook stop` deleted a Worker's saved lint notes when it stopped, so findings the Worker never received (or received and ignored) were lost. Now the Gate lints every file the branch changed, as it is now, with the Project's `checks/lint.json`; any findings refuse the stop with a `continue` naming them.

**Blocked by:** 13, 15

**Status:** done

**Model hint:** opus

- [x] A branch whose changed files have lint findings is refused at stop, naming file and line
- [x] Findings in the reason are one line, capped at ten plus "...and N more" (cap shared with post-invocation)
- [x] A fixed branch is not refused
- [x] Inside a continuation the Worker may stop; the Gate's record keeps the findings as `refused`
- [x] Tests only through the `guild` seam

## Comments

- **Why the whole diff, not the saved notes:** post-invocation takes the notes when it delivers them, so a Worker that read its findings and stopped without fixing them would leave no notes behind. Linting every changed file at stop catches both cases.
- **Retry limit:** the existing loop guard (one refusal, then never inside a continuation) applies, so a Worker gets one bounce for lint. The leftover findings stay in `state/gate-requests.jsonl` for the Verifier and Reviewer.
- **Order:** files outside the Role's allowed files are refused first; lint runs only on a branch inside its allowed files.
