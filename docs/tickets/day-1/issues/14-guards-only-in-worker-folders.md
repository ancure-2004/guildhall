# 14: Guards only in Worker folders

**What to build:** Guildhall's Rails stop touching the Master's and the Chief's agy sessions, and Workers always get a clear answer. Ticket 12's run 1 showed that agy reads a PreToolUse answer without a `decision` as deny, that `allow` means "approve without asking", and that agy's session `cwd` can be a different folder from the Worker's.

1. **Hooks move out of the global agy plugin into each Worker's folder.** `guild adapter install agy` keeps the four Role agents in the plugin but no longer registers hooks there, and removes the `guild` hook entry an earlier install wrote. A new command writes the hooks into one Worker folder: `<worktree>/.agents/hooks.json` (merged with any existing hooks file, never clobbering a Project's own entries), and adds it to that worktree's git exclude so it is never in a diff or a commit. The Runner (Day 3) will call it for every Worker; ticket 12's run 2 calls it by hand.
2. **Workers always get a decision.** PreToolUse answers `{"decision":"allow"}` when an action is fine and `{"decision":"deny","reason":…}` when not; never `{}`. Without the Worker badge (`GUILD_TICKET`), PreToolUse denies with a reason saying this folder belongs to a Guildhall Worker and Workers are started by the Runner. PostToolUse and Stop keep answering `{}` when they have nothing to say (agy's docs allow that there).
3. **The Project folder comes from a badge, not from agy.** A new `GUILD_PROJECT_DIR` (the Worker's worktree, set at launch) is the Project root for Rail 1, Rail 2 and the Gate. Missing: writes are denied and the Gate answers "not checked".
4. **Protect the guard file, narrowly.** Every Role is denied editing `.agents/hooks.json` in the Project (file tools and shell). The shell rule stops matching every `.agents` mention (herald keeps real skills in `.agents/skills/`) and matches only `.agents/hooks.json`.

**Blocked by:** 07, 08, 09, 10, 13

**Status:** done

**Model hint:** opus

- [x] Installing into a temp HOME leaves no `guild` hooks in the global plugin, keeps the Role agents, and removes a `guild` hook entry left by an earlier install
- [x] The per-Worker command writes a working `.agents/hooks.json` (each registered command reaches guild), keeps a Project's own hooks, and the file never shows in `git status`
- [x] Every PreToolUse answer has a `decision`; tests cover allow, deny, no badge, unreadable input
- [x] Rail 1, Rail 2 and the Gate use `GUILD_PROJECT_DIR`; a payload `cwd` pointing elsewhere changes nothing
- [x] `.agents/hooks.json` edits denied for every Role; `ls .agents/skills` in a shell is not denied
- [x] Tests only through the `guild` seam, temp HOME and fixture Projects; no real agy

## Comments

- **Command:** `guild adapter worker-hooks agy <worker-dir>` (`guild/src/adapter.ts`; agy parts in `writeAgyWorkerHooks`, `adapters/agy/install.ts`; git hiding in `adapters/git-hide.ts`, shared by any future Adapter). `<worker-dir>` must be the top folder of a git checkout, else exit 1 and nothing is written. Writes only `<worker-dir>/.agents/hooks.json` (hook name `guild`, same handlers and timeouts as ticket 10, absolute node + guild bin) and the exclude line; never touches HOME. Prints `created`/`updated`/`hid` lines or `no changes`. Run it from the Home's main checkout: the hook commands point at the `guild` that wrote them.
- **Hiding from git:** untracked file: a `/.agents/hooks.json` line in `git rev-parse --git-path info/exclude` (the common dir, shared by all worktrees; same path in each, so harmless). If the Project tracks its own `.agents/hooks.json`, an exclude can't hide changes, so guild sets `skip-worktree` on it in that worktree's index instead: the merge never shows in `git status`, is never staged by `git add -A`, and the Gate's `git diff` doesn't see it. The Project's other checkouts keep their file unchanged. Limit: a skip-worktree file can make a later `git checkout`/`rebase` that touches it in that worktree complain; Worker worktrees are throwaway, so acceptable.
- **`install agy`** no longer writes the plugin's `hooks.json`; if one exists it removes only the `guild` entry (other hook names stay). The Master's machine still has the run-1 entry (`"enabled": false`) until the next `guild adapter install agy`.
- **Decisions:** PreToolUse answers `{"decision":"allow"}` for everything it doesn't deny (non-write tools, harmless shell commands, a payload with no tool call). No badge: PreToolUse denies every tool with "this folder belongs to a Guildhall Worker ... Workers are started by the Runner", even with unreadable input; PostToolUse and Stop answer `{}`.
- **`GUILD_PROJECT_DIR`:** read in `readHookInput` (`HookInput.projectDir`). Rail 1 resolves relative paths against it and uses it as the Project boundary; Rail 2 lints there; the Gate diffs there and records `projectDir` (was `cwd`) in `state/gate-requests.jsonl`. agy's `cwd` is kept on the input but no longer used for any decision. Unset, relative or missing folder: writes denied, no lint (stderr says why), Gate `not checked`. The folder is taken as given, not its git top level.
- **Guard file deny as data:** `roles/project.json` holds Project-relative denies for every Role (today only `.agents/hooks.json`), checked after the Project boundary and before the Role's own denies; `loadRole` treats `project` like `home` (not a Role). The shell pattern stays in `DENIED_COMMANDS` (code): it now matches `.agents/hooks.json` and the bare `.agents` folder as one argument (`rm -rf .agents`, `mv .agents x`), since removing the folder removes the guard file; any `.agents/<other>` path such as `.agents/skills/` is allowed. That second match is slightly wider than "only `.agents/hooks.json`"; `ls .agents` is denied too, `ls .agents/skills` is not.
- **Still unconfirmed (ticket 12 run 2):** that agy loads `<worktree>/.agents/hooks.json` when the worktree is only the second workspace (agy's `default-cli-project` pin put another folder first in run 1). If it doesn't, the launch must make the worktree the first workspace, or the Runner must override the pin.
