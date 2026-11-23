# 05: Doc comments only, no inline lint config

**What to build:** comments go stale and a Worker trusts a stale comment over the code under it. So the only comment allowed is a `/** */` doc comment directly above the code it explains; a why goes in it, or in an ADR or `adapters/agy/FACTS.md` that it points to. The rule checks a comment's position, never its words. Inline lint config (`eslint-disable`) does nothing, so every exception lives in `eslint.config.js`, which only a Check-maker Ticket may change. The rule starts as a warning; the existing comments are cleared file by file, then it becomes an error.

**Blocked by:** 01

**Status:** done

**Model hint:** opus (rule), haiku (cleanup batches)

- [x] Local rule `guild/doc-comments-only` in `eslint.config.js`, warn; `linterOptions.noInlineConfig`
- [x] Bad and good examples in `checks/doc-comments-rule.test.ts`
- [x] `eslint.config.js` header says local rules are allowed, each with examples in `checks/`
- [x] Existing comments cleared: no warnings left (200 at start, across 34 files)
- [x] Rule switched to error

## Comments

- The Master chose a local rule (A) over a Check-only script (B, never seen at edit time) and skipping the ban (C), and the stricter "doc comments only" over allowing pointers and disable reasons as separate kinds: one shape, nothing to judge.
- Cleanup done by two Haiku subagents on disjoint folders, reviewed by the Chief: only comment lines changed; every reason kept as a doc comment; one narration comment deleted (`// closing quote and comma` in `backlog.ts`). Rule switched to error.
- Review fix: a doc comment directly above a closing `}`, `)` or `]` is reported too, since it explains no code. Edge cases tested: above a closing brace, above another comment, after a shebang, in a `.js` file.
