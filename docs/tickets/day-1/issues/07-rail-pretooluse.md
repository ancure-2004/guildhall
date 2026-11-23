# 07: Rail: PreToolUse

**What to build:** the first Rail. `guild` reads a PreToolUse hook's JSON and answers allow or deny: an edit outside the current Role's allowed files is denied with a one-line reason, and any write to the Backlog is denied for every Role.

**Blocked by:** 02, 04

**Status:** done

**Model hint:** opus

- [x] Tests send hook JSON into `guild` and assert allow or deny for each Role, using ticket 04's allowed-files data
- [x] Backlog writes are denied for all four Roles
- [x] Deny output is one line the Worker can act on
- [x] One hook entry point in `guild` that tickets 08 and 09 extend

## Comments

- Entry point: `guild hook <event>` (`guild/src/hook/index.ts`). Reads hook JSON on stdin, prints one JSON line on stdout, always exits 0 (agy's exit codes are undocumented and failing hooks are skipped, i.e. fail-open). Unreadable input on `pre-tool-use` is denied. Only an unknown `<event>` exits 1, since that is an install bug.
- The Role comes from `GUILD_ROLE`, set when the Worker is launched (agy's payload has no Role). **When `GUILD_ROLE` is missing or empty, or names no `roles/<role>.json`, every file write is denied.** Tools that write no file get `{}` (no opinion): guild never sends `allow` for them, because agy's `allow` skips permission prompts.
- Check order: Home-wide denies from `roles/home.json` (the Backlog and the Home's own machinery: `roles/`, `playbooks/`, `guild/`, `adapters/`, `skills/`; relative to the Home root), then the Project boundary (git top level of the payload's `cwd`), then the Role's `deny`, then its `allow`. Symlinks and `..` are resolved before matching.
- **Unconfirmed:** agy's file-tool names and path arg keys are not documented. `guild/src/hook/tool-call.ts` is the one place that maps them: a list of known names plus a name pattern, and path args found by key (`TargetFile`, `AbsolutePath`, `file_path`, `path`, ...). A write tool with no path found is denied. Confirm with a real payload in ticket 12.
- Shell tools (`run_command` and similar names, mapped in `guild/src/hook/tool-call.ts`) are judged too, for story 35: every Role is denied a command that names the Backlog folder (`backlog/`, or `backlog` as a whole argument) or runs `tasks-axi`. Other commands get `{}`. **This is a heuristic, not a sandbox:** a command that builds the path another way (variables, `find`, a script) still gets through, and a shell command can still write files outside the Role's allowed files. The Gate, not this Rail, is what a Worker can't get past.
- Ticket 13 added a second shell deny for every Role: a command naming a `.gemini` folder (`~/.gemini`, `$HOME/.gemini`, any path through it, so the `guildhall` plugin and agy's hooks and agents), a `.agents` folder, or running `agy plugin(s)`. Both denies are the list `DENIED_COMMANDS` in `guild/src/hook/pre-tool-use.ts`, the one place for this heuristic. Same limits: `cd ~; cd .gemini` is denied but `cd ~; cd .g*` or a script is not. The Gate's diff check (ticket 13) now catches shell writes inside the Project; nothing catches a clever shell write to agy's config outside it.
