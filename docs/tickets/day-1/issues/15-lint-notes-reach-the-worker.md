# 15: Lint notes reach the Worker

**What to build:** lint findings from Rail 2 actually reach the Worker's model. Ticket 12's run 2 showed agy drops `injectSteps` returned from PostToolUse: guild found "src/app.txt:2: TODO found" twice and the Worker never saw it. agy documents `injectSteps` for PreInvocation and PostInvocation (PostInvocation runs after a turn's tool calls finish, before the model is called again).

So: PostToolUse keeps linting the edited file, but instead of answering with the note it saves the findings for that Worker conversation (keyed by `conversationId`, in the Home's gitignored state folder, overridable by env for tests), and answers `{}`. A new `guild hook post-invocation` handler delivers and clears the saved findings as one `injectSteps` system message, or answers `{}` when there are none. Findings for a file that was edited again and is now clean are not delivered stale. The Worker hooks written by `guild adapter worker-hooks agy` register the new event.

**Blocked by:** 08, 14

**Status:** done

**Model hint:** opus

- [x] PostToolUse with findings answers `{}` and saves them for that conversation; a clean re-edit of the same file clears that file's findings
- [x] `guild hook post-invocation` delivers saved findings once, as a single `injectSteps` system message, then clears them; nothing saved means `{}`
- [x] Findings of one conversation never reach another
- [x] Without the Worker badge, post-invocation answers `{}` (no state touched)
- [x] The Worker hooks file registers PostInvocation; existing worker-hooks tests updated
- [x] Tests only through the `guild` seam; no real agy

## Comments

- **Store:** `guild/src/hook/lint-notes.ts`. `<state>/lint-notes/<conversationId>/<encodeURIComponent(file)>.note`, one note per (conversation, Project file), findings one per line; `<state>` is `GUILD_STATE` or the Home's `state/` (`stateDir()` moved from `gate.ts` to `guild/src/state.ts`). A save writes a temp file and renames it into place; a clean re-edit or a deleted file removes that file's note. A take renames each note to a private name before reading and deleting it, so overlapping hooks never lose a finding (test: six PostToolUse at once) and never deliver one twice. Empty conversation folders stay behind (removing them could race a save); they are tiny.
- **Delivery:** `guild hook post-invocation` (`guild/src/hook/post-invocation.ts`) takes all notes, sorted by file, capped at 10 lines plus "...and N more" (the cap moved here from PostToolUse), as one `messageToWorker` system message: "lint findings in files you edited; fix them now:". No `terminationBehavior`: PostInvocation runs after tool calls, and the loop continues anyway then. `messageToWorker` in `input.ts` stays the only place with agy's `injectSteps` shape.
- **Edge cases:** PostToolUse with no `conversationId` lints nothing and says so on stderr (findings could never be delivered). A `conversationId` that isn't a safe folder name (`[A-Za-z0-9][A-Za-z0-9._-]*`; agy sends UUIDs) is an error, so the hook answers `{}`. Without the badge, post-invocation answers `{}` without running, so saved notes stay for the real Worker.
- **Worker hooks:** `PostInvocation: [handler("post-invocation", 10)]` (flat list, like Stop).
- **Still unconfirmed in real agy:** that PostInvocation's `injectSteps` reaches the model. The next smoke run (ticket 12 style) should edit a file with a TODO and check the Worker fixes it.
- **Review fix, stale notes:** a note now only marks a file to recheck. `guild hook post-invocation` takes the noted files and lints each again with the Project's `checks/lint.json` command (shared code in `guild/src/hook/lint.ts`) before delivering, so a file fixed, changed or deleted by a shell command since the edit gets only its current findings, or nothing. Without `GUILD_PROJECT_DIR` or a lint config at delivery, nothing is delivered (stderr says why). `guild hook stop` drops the conversation's notes whenever it lets the Worker stop; on `continue` the Worker carries on, so they stay. Tests through the seam: shell-fixed, shell-changed and deleted files, a second post-invocation answering `{}`, and post-invocation after Stop answering `{}`.
