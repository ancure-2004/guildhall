# 04: One writer per state file

**What to build:** today `gate.ts`, `hook/index.ts` and `hook/lint-notes.ts` each write to disk themselves. Every durable file under `state/` gets one owning module, and a built-in lint rule refuses file writes from `node:fs` anywhere else, with a message naming the owner.

**Blocked by:** 03

**Status:** needs-triage

**Model hint:** opus

- [ ] One module owns each state file; others call it
- [ ] Lint refuses `node:fs` write functions outside the owners, message names where to write instead
- [ ] A Check test in `checks/` shows the rule fires (like `checks/seam-rule.test.ts`)
- [ ] Existing tests pass; tests only through the `guild` seam

## Comments
