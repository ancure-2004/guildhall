# 12: Manual real-agy smoke test

**What to build:** one cheap, manual run of real agy through the installed Adapter, to confirm the hooks fire and a Role agent starts. Uses a little quota, so the Master runs it.

**Blocked by:** 01-11

**Status:** ready-for-human

**On hold:** the Master decides whether and when to run this after 01-11 are done.

- [ ] Plan for the run agreed with the Master first
- [ ] Hooks still run in the mode headless Workers use (auto-approve / `--dangerously-skip-permissions`)
- [ ] Does `agy --sandbox` stop shell commands from writing outside the workspace (e.g. into `~/.gemini`)? If yes, Workers always launch with it: that is the real lock on the guards, not the text pattern
- [ ] Does agy read hooks once at session start, or re-read them on every call? (decides whether deleting the hook file mid-run switches the guards off)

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
