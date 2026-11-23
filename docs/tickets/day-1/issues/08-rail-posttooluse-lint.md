# 08: Rail: PostToolUse lint

**What to build:** after a Worker edits a file, that file is linted and only terse findings come back, so the Worker fixes problems while it still has the context (spec story 65).

**Blocked by:** 07

**Status:** ready-for-agent

**Model hint:** opus

- [ ] The lint command comes from the Project's config, not hard-coded
- [ ] **Stub:** the fixture Project uses a fake linter; herald's real eslint arrives on Day 4
- [ ] Clean file means no output; findings are short and point at file and line
