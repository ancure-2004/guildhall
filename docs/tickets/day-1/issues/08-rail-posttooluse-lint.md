# 08: Rail: PostToolUse lint

**What to build:** after a Worker edits a file, that file is linted and only terse findings come back, so the Worker fixes problems while it still has the context (spec story 65).

**Blocked by:** 07

**Status:** done

**Model hint:** opus

- [x] The lint command comes from the Project's config, not hard-coded
- [x] **Stub:** the fixture Project uses a fake linter; herald's real eslint arrives on Day 4
- [x] Clean file means no output; findings are short and point at file and line

## Comments

- Entry point: `guild hook post-tool-use` (`guild/src/hook/post-tool-use.ts`), registered in `HANDLERS` next to `pre-tool-use`. Lints every file `writeTargets()` finds for the call that still exists and sits inside the Project; non-write tools, deleted files and files outside the Project get `{}`.
- **Config:** the lint command lives in the Project, at `checks/lint.json`: `{"command": ["npx", "eslint", "--format", "unix", "{file}"]}`. argv (no shell); `{file}` is replaced by the path relative to the Project root, and the command runs there with a 20 s timeout. Exit 0 = clean, no output. Any other exit: each non-empty stdout/stderr line is a finding, with the Project root stripped from absolute paths, capped at 10 lines plus "...and N more". The linter should print `file:line: message` (eslint `--format unix`, ruff `--output-format concise`). No `checks/lint.json` = no per-edit lint. Why `checks/`: Project-specific Checks live in the Project (ADR 0001), and `checks/**` is already denied to Builders and allowed to Check-makers, so a Builder can't switch its own lint off. A command that can't start comes back as one finding (`<file>: lint could not run (...)`), not a silent pass.
- **Stub:** the fixture's fake linter (`checks/fake-lint.sh` in the test) flags lines containing `TODO`. herald's real `checks/lint.json` (eslint/ruff) is Day 4. One command per Project for now; herald has both Python and TS, so Day 4 will likely need a per-glob list of commands.
- **Feedback channel (UNCONFIRMED, for ticket 12):** findings return from PostToolUse itself as `{"injectSteps":[{"systemMessage":{"systemMessage":"<findings>"}}]}`. agy documents `injectSteps` only for Pre/PostInvocation and says PostToolUse expects `{}`; this was the simplest single-hook design. The shape is built in one place, `messageToWorker()` in `guild/src/hook/input.ts`. Ticket 12: edit a file with a TODO-style finding and check the message reaches the model. If agy ignores it, change only `messageToWorker` to queue the text (per `conversationId`) and add a `post-invocation` handler that injects the queue.
- `run_command` edits (e.g. `sed -i`) are not linted, same gap as ticket 07; the Gate's project-wide lint (Day 3) covers them.
