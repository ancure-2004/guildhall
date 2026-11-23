# 07: A Rail keeps the Chief out of the Backlog

**What to build:** sweep item N3 (ticket 06). `AGENTS.md` says "`guild` is the only way into the Backlog; a Rail denies direct edits", but Rails run only in Worker folders, so nothing stops the Chief from editing `backlog/` directly. A new command `guild home-rail <harness>` reads one PreToolUse hook call and denies a file write under the Home's `backlog/`, or a shell command naming `backlog/`, `backlog.md` or `tasks-axi`, with a reason naming `guild request add` and `guild today`. Anything else gets the harness's "no opinion" answer, so the Master's normal permission prompts stay as they are. Claude Code wiring in the Home's committed `.claude/settings.json`; agy wiring waits on the Master (see Comments).

**Blocked by:** 06

**Status:** done

**Model hint:** opus

**Copy from:** `guild/src/hook/pre-tool-use.ts` (deny reasons, one line each)

- [x] `guild home-rail claude-code` denies Edit/Write/MultiEdit/NotebookEdit under `<Home>/backlog/` (absolute or relative to the payload's `cwd`), in Claude Code's PreToolUse deny shape
- [x] It denies Bash commands naming `backlog/` or `backlog.md`, or running `tasks-axi`; a bare word "backlog" (e.g. `grep -rn backlog docs`), a mention of tasks-axi, and `guild` itself are fine
- [x] Anything else: empty stdout, exit 0 (Claude Code's normal permission flow)
- [x] Unreadable input fails open with one stderr line: a broken guard must not lock the Master out of the Home
- [x] `.claude/settings.json` registers it for those tools; a test reads the file
- [x] `AGENTS.md` says what holds it
- [x] Tests only through the `guild` seam
- [x] agy: `guild home-rail agy` (deny for the Backlog, `ask` otherwise), written into the Home by `guild adapter home-hooks agy <Home>`, checked in a real agy session

## Comments

- **Claude Code: done.** `guild/src/commands/home-rail.ts` is the first command written whole in its own file (no re-export), so it is the Copy-from file for the next command. Live check: the Rail blocked the Chief's own shell command in this session, because that command held docs text mentioning tasks-axi. The pattern was narrowed to running it (at the start of a command or after `;`, `&`, `|`, `(`); a mention is fine. A quoted path, as in a search for the literal text "backlog/", is still denied: the Rail can't tell a search from a read, and its message names guild. Write such text with the Edit tool.
- **agy: waits on the Master.** agy's PreToolUse has no "no opinion" answer: `{}` is deny and `allow` approves without asking (adapters/agy/FACTS.md, Hook answers). So a Home hook in the Master's own agy Chief sessions would also auto-approve every other edit and command there. Whether agy loads the Home's `.agents/hooks.json` when the Home is not the first workspace is also unconfirmed (FACTS.md, Unconfirmed). Options: answer `allow` (fine if the Chief's agy sessions run with `--dangerously-skip-permissions` anyway), try `ask` in one real agy run, or keep the agy Chief on prose.
- **agy: done, with `ask`.** The Master starts the agy Chief as a plain `agy` in the Home, which is agy's default project, so the Home's `.agents/hooks.json` loads. The Master's preset is TURBO, which never prompts, so `ask` changes nothing there. Real run 2026-11-24: `git status` and a new file ran as usual, and an edit of the Backlog was refused with the guild reason, which the model quoted. Recorded in `adapters/agy/FACTS.md` [CH]. Under TURBO, `ask` and `allow` can't be told apart; a stricter preset needs a retest (FACTS.md, Unconfirmed). `guild adapter home-hooks agy <Home>` writes the hooks file (mirrors `worker-hooks`; hidden from git), so the Chief's Rail lives in a file only guild writes.
