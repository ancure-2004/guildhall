# 15: Lint notes reach the Worker

**What to build:** lint findings from Rail 2 actually reach the Worker's model. Ticket 12's run 2 showed agy drops `injectSteps` returned from PostToolUse: guild found "src/app.txt:2: TODO found" twice and the Worker never saw it. agy documents `injectSteps` for PreInvocation and PostInvocation (PostInvocation runs after a turn's tool calls finish, before the model is called again).

So: PostToolUse keeps linting the edited file, but instead of answering with the note it saves the findings for that Worker conversation (keyed by `conversationId`, in the Home's gitignored state folder, overridable by env for tests), and answers `{}`. A new `guild hook post-invocation` handler delivers and clears the saved findings as one `injectSteps` system message, or answers `{}` when there are none. Findings for a file that was edited again and is now clean are not delivered stale. The Worker hooks written by `guild adapter worker-hooks agy` register the new event.

**Blocked by:** 08, 14

**Status:** ready-for-agent

**Model hint:** opus

- [ ] PostToolUse with findings answers `{}` and saves them for that conversation; a clean re-edit of the same file clears that file's findings
- [ ] `guild hook post-invocation` delivers saved findings once, as a single `injectSteps` system message, then clears them; nothing saved means `{}`
- [ ] Findings of one conversation never reach another
- [ ] Without the Worker badge, post-invocation answers `{}` (no state touched)
- [ ] The Worker hooks file registers PostInvocation; existing worker-hooks tests updated
- [ ] Tests only through the `guild` seam; no real agy
