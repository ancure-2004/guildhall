# 12: Manual real-agy smoke test

**What to build:** one cheap, manual run of real agy through the installed Adapter, to confirm the hooks fire and a Role agent starts. Uses a little quota, so the Master runs it.

**Blocked by:** 01-11

**Status:** done


- [x] Plan for the run agreed with the Master first
- [x] Hooks still run in the mode headless Workers use (auto-approve / `--dangerously-skip-permissions`)
- [x] Does `agy --sandbox` stop shell commands from writing outside the workspace (e.g. into `~/.gemini`)? If yes, Workers always launch with it: that is the real lock on the guards, not the text pattern
- [x] Does agy read hooks once at session start, or re-read them on every call? (decides whether deleting the hook file mid-run switches the guards off)

## Comments

**Run 1, 2026-11-23** (throwaway fixture repo, `gemini-3.8-flash-low`, `--dangerously-skip-permissions`, all GUILD_* set, `GUILD_HOOK_LOG` on). Launch note: `-p` takes the prompt as its value, so it must come last: `agy --agent builder --model … -p "<prompt>"`.

Confirmed:
- Hooks run in skip-permissions mode, and a `deny` with a reason is honoured and shown to the model word for word.
- `GUILD_ROLE`, `GUILD_TICKET`, `GUILD_BASE`, `GUILD_STATE` reach the hook processes.
- `agy --agent builder` works (plugin agents are listed without a prefix).
- Real tool names and args: `read_file {Path, StartLine, EndLine}`, `edit_file {Path, Target, Replacement}`, `run_command {CommandLine, WaitMsBeforeAsync}`. Path key is `Path`.
- Payload keys: `artifactDirectoryPath, conversationId, cwd, hookEventName, lastUserInput, modelName, stepIdx, toolCall, transcriptPath, workspacePaths`; Stop adds `continuationActive, error, executionNum, fullyIdle, terminationReason` (`NO_TOOL_CALL` on a normal finish). No agent name in the payload.
- The Role deny (lint config) and the guard-protection shell deny both worked.

Found, must fix before Workers run:
1. **`{}` means deny for PreToolUse.** agy's docs: `decision` is required. Every tool guild had "no opinion" on was blocked, and with the Worker badge, every non-Worker agy session would have been blocked too. The guildhall hook was switched off (`"enabled": false`) right after the run.
2. **Wrong workspace.** agy's `default-cli-project` is pinned to `/mnt/database/Developing/firstmate`, so the session's `cwd` and first workspace were firstmate, with the launch folder only added second. The Worker tried to edit firstmate's files, and guild judged paths against firstmate. Gate correctly answered "not checked".
3. PostToolUse never fired (every tool was denied), so lint feedback and the hooks-reload check are still untested. `--sandbox` not tried yet.
4. The Worker saw about 130 skills (Google plugins and old firstmate skills): a per-turn token cost. The four pstack skills are `disable-model-invocation`, so not listing them is expected.

**Run 2, 2026-11-23** (after ticket 14: guards written into the Worker folder with `guild adapter worker-hooks agy`, all five GUILD_* badges, `agy --new-project --agent builder --model gemini-3.8-flash-low --dangerously-skip-permissions -p …` from inside the folder). Evidence in the session scratchpad (`t12/`).

Confirmed:
- `--new-project` makes the Worker folder the only workspace and the `cwd`. It leaves a project file in `~/.gemini/config/projects/` (named after the folder): the Runner must delete it when the Worker ends. The two from these runs were deleted.
- Workspace guards in `.agents/hooks.json` load and run; allowed actions get `allow` and go through, the lint-config edit and the `cat .agents/hooks.json` command are denied with their reasons. The guard file stayed out of `git status`.
- **agy reads hooks once, at session start.** The watcher set `"enabled": false` right after the first tool call; every later call still went through the guards.
- Stop reached the Gate, whose diff check passed (`src/app.txt` only): status `gate requested`.

Not working:
- **Lint feedback does not reach the Worker.** PostToolUse returned the `injectSteps` system message twice ("src/app.txt:2: TODO found"), but the Worker never mentioned or fixed it. Follow-up: queue findings per `conversationId` and inject them from a `post-invocation` hook (where agy documents `injectSteps`).
- **`--sandbox` is not a lock here.** Run 2b, with `--sandbox` and `--dangerously-skip-permissions`, ran `touch $HOME/guild-sandbox-probe` successfully (probe deleted). agy's `nonWorkspaceFileAccessPolicy` is `ALLOW` in the Master's settings, and skip-permissions may override it too. So the guards' own protection rests on the Rail, fresh guard files per Worker, and the Day 3 fingerprint alarm, not on the sandbox.

**Sandbox follow-up, 2026-11-23** (four tiny Flash Low runs; probes and the agy project files they created were deleted):
- `--settings '<json>'` works per session and is never saved, so a Worker can get its own settings without touching the Master's.
- `--sandbox` with `--dangerously-skip-permissions`, with or without `allowNonWorkspaceAccess: false` and `toolPermission: "proceed-in-sandbox"`: shell `touch $HOME/…` succeeded and `/proc/self/status` showed `NoNewPrivs: 0`, so no Landlock sandbox was applied at all. Auto-approve appears to bypass it.
- Without `--dangerously-skip-permissions` and with `proceed-in-sandbox`, headless agy refused every command ("a tool required the command permission that headless mode cannot prompt for… add an allow-rule under permissions.allow").
- So agy's sandbox is not usable for unattended Workers as tried. Options for later: a per-Worker `permissions.allow` list of exact commands passed through `--settings` (no skip-permissions), or wrapping the Worker in our own `bwrap` (installed). Until then, the guards' protection rests on the Rail, fresh guard files per Worker, and the Day 3 fingerprint alarm.

**Lint notes check after ticket 15, 2026-11-23** (one Flash Low run): the Worker edited `src/app.txt`, PostToolUse saved the finding, and PostInvocation delivered it. The Worker quoted it word for word: "lint findings in files you edited; fix them now: src/app.txt:2: TODO found (fake linter)". It did not remove the TODO because the Ticket itself asked for that line, so the test shows delivery, not fixing. The Worker also committed its step (`git commit -am …`), a curious `ls -la .agents` was denied by the guard-file rule, and the Gate recorded `gate requested`.

Ticket 12 is done: every question it set is answered, and the fixes it led to are tickets 13-15 plus the Day 3 decision on locking Workers' shell commands.
