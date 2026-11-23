# 13: Close the shell gap

**What to build:** a Worker can't get around its Role's key card by using a shell command instead of a file tool. Two layers:

1. **The Gate's first real check.** When a Worker says it is done, the Gate compares the Worker's branch with its base commit and refuses completion if any changed file is outside the Role's allowed files (same rules as Rail 1: `roles/<role>.json` plus `roles/home.json`). This catches every route a file could have been changed by, shell included. The refusal reason names each offending file, and the Worker is told to undo those changes. The base commit reaches the Gate the same way the Role and Ticket do (an env var set at launch, e.g. `GUILD_BASE`); with no base, the check can't run and says so instead of passing.
2. **Protect the Rails themselves.** Rail 1 denies, for every Role, shell commands that touch agy's hook, plugin or agent config (the Home's `guildhall` plugin folder, agy's global config folder, a workspace `.agents/` folder), so a Worker can't switch the guards off.

**Blocked by:** 07, 09, 10

**Status:** done

**Model hint:** opus

- [x] A Builder branch that changed `eslint.config.js` (by any means) is refused at the Gate with a one-line reason; an allowed-only branch is not refused
- [x] Refusal uses the existing Stop loop guard (no endless loop)
- [x] Missing base commit: no pass is recorded and the reason says why
- [x] Shell commands touching agy's hook/plugin/agent config are denied for every Role
- [x] Tests only through the `guild` seam with the fixture Project; Role-matching logic shared with Rail 1, not duplicated

## Comments

- **Gate check:** `requestGate` in `guild/src/gate.ts` lists every file the Worker's checkout changed since `GUILD_BASE` (`git diff --name-only --no-renames <base>`, so committed, staged, unstaged, deleted, and both sides of a rename, plus untracked non-ignored files) and judges each with `judgeWrite` from `guild/src/hook/allowed-files.ts`, the same function Rail 1 uses (Home-wide denies, Project boundary, Role deny, Role allow). Any miss: `refused`, with one line naming every offending file and telling the Worker to undo them; `stop.ts` maps that to `continue` once (the existing `continuationActive` guard). Every verdict is recorded in `state/gate-requests.jsonl`, refusals included, with `base` and `reason`.
- **Base:** `GUILD_BASE`, set at launch like the Role and Ticket: `GUILD_ROLE=<role> GUILD_TICKET=<id> GUILD_BASE=$(git rev-parse HEAD) agy --agent <role>` from the fresh branch (AGENTS.md, adapters/README.md). Unset or not a commit: status `not checked` with the reason, on stderr too, and the Worker may stop (it can't fix that, so looping it would be pointless). `not checked` is never a pass.
- **Limits:** gitignored files are not seen (a Worker could edit an ignored file unnoticed; it would not reach the PR either). The check runs in the Worker's own checkout, so it trusts that checkout's `.git`; the real Gate (Day 3) should rerun it from the Home against the branch. Without `GUILD_ROLE` every changed file is refused.
- **Rail 1 shell:** every Role is denied a command naming a `.gemini` folder (agy's global config, so `~/.gemini/config/plugins/guildhall/`, its hooks and agents; also a Project's own `.gemini/`), a `.agents` folder, or running `agy plugin(s)` (which can `disable guildhall`). One list, `DENIED_COMMANDS` in `guild/src/hook/pre-tool-use.ts`, beside the Backlog deny. **A heuristic, not a sandbox:** a command that builds the path another way (variables like `$G/config`, globs like `~/.g*`, `find -exec`, a script file) gets through. agy's config is outside the Project, so the Gate can't catch that; ticket 12 could check whether agy offers a real lock (e.g. a read-only plugin folder or policy setting).

**Follow-up for Day 3 (the Runner):** the shell pattern runs *before* a command, but a command that hides the path can still slip past it, and after that the guards may be gone for the rest of that run. The Runner, which is a script outside the Worker, should fingerprint the Home's agy plugin folder and the Home's own machinery (`roles/`, `guild/`, `adapters/`, `playbooks/`, `skills/`) before and after every Worker run. Even if agy loads the hook list once at session start, guild re-reads the Role files and runs its own code fresh on every hook call, so those files matter mid-run too. On a mismatch: mark the Ticket Blocked, tell the Master, and reinstall the plugin before the next Worker starts. Stronger still, if ticket 12 shows `agy --sandbox` keeps shell writes inside the workspace, Workers always launch sandboxed.
