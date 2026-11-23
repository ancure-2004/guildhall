# 04: One writer per state file

**What to build:** today `gate.ts`, `hook/index.ts` and `hook/lint-notes.ts` each write to disk themselves. Every durable file under `state/` gets one owning module, and a built-in lint rule refuses file writes from `node:fs` anywhere else, with a message naming the owner.

**Blocked by:** 03

**Status:** done

**Model hint:** opus

- [x] One module owns each state file; others call it
- [x] Lint refuses `node:fs` write functions outside the owners, message names where to write instead
- [x] A Check test in `checks/` shows the rule fires (like `checks/seam-rule.test.ts`)
- [x] Existing tests pass; tests only through the `guild` seam

## Comments

- Each durable file already had one writer, so no code moved: `gate.ts` (`state/gate-requests.jsonl`), `hook/lint-notes.ts` (`state/lint-notes/`), `hook/index.ts` (`GUILD_HOOK_LOG`), `adapters/install-log.ts` (all harness config, through `InstallLog`). The rule makes that mechanical: built-in `no-restricted-imports` over `node:fs`, `fs` and their `/promises` forms, for write, append, rename, rm, unlink, copy, symlink, truncate and write streams; namespace imports are caught too. `mkdirSync` and reads stay free. The Backlog's writer is `tasks-axi`, behind `backlog.ts`.
- Check examples must use real file paths: typed lint can't parse a file that doesn't exist (it reports a parse error, not the rule).
