# agy facts Guildhall depends on

Confirmed only (agy 1.5.15). Each fact cites its source; a fact with no source belongs under "Unconfirmed". When agy behaves differently, fix the fact here with the new evidence in the same diff as the code change.

Sources: docs under `~/.gemini/antigravity-cli/builtin/skills/`: **[hooks]** `agy-customizations/docs/hooks.md`, **[plugins]** `agy-customizations/docs/plugins.md`, **[json]** `agy-customizations/docs/json_configs.md`, **[skills]** `agy-customizations/docs/skills.md`, **[cust]** `agy-customizations/SKILL.md`, **[migrate]** `migrate-agent-settings/SKILL.md`. **[help]** `agy --help`. **[R1]**, **[R2]**, **[SB]**, **[LN]**: ticket 12's Run 1, Run 2, Sandbox follow-up and Lint notes check (`docs/tickets/day-1/issues/12-manual-agy-smoke.md`). **[T06]**: ticket 06 Comments (tasks-axi runs). **[CH]**: the Chief's Backlog Rail check, 2026-11-24 (`docs/tickets/agent-friendly/issues/07-chief-backlog-rail.md`). **[H-01]**: the first real Project Worker run, 2026-11-24 (summary in `docs/tickets/day-2/README.md`; its logs are private). **[BW]**: the bwrap trial, 2026-11-25 (`docs/tickets/day-3/issues/02-bwrap-trial.md`). **[FT]**: the Chief's strace of agy in a throwaway HOME with `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`, 2026-11-27 (`docs/tickets/day-4/issues/17-workers-log-in-from-a-file.md`). **[P5]**: the Chief's real agy check PROOF-05 after day-4 tickets 17 and 18, 2026-11-27 (Comments of ticket 17; its logs are private). **[DR]**: the Chief's door check for cloud agents, 2026-11-27 (agy 1.5.18). **[SC]**: the Chief's screen probe for C3.4, 2026-11-28: a read-only remote agent on herald, Flash Low, asked to run `git status --short` three times and `ls` once, reply a word and wait; 4 minutes of raw screen recorded (private). **[PR]**: the first real Cloud Worker run through the Runner, H-20 on herald, 2026-11-28 (its records are private). **[IB]**: ticket IB.1 probe: herald installs bound read-only into fresh clone inside bwrap, 2026-11-29.

## Hook files and loading

- One `hooks.json` per customization root. Top-level key = hook name; `"enabled": false` switches one off. Same event across hook names: merged, run in sequence. [hooks]
- Locations: global `~/.gemini/config/hooks.json`; plugin root `<plugin>/hooks.json` (runtime reads only the root, not `hooks/hooks.json`) [plugins]; workspace `.agents/hooks.json` (also `.agent/`, `_agents/`, `_agent/`), found by walking from the cwd up to the repo root. [cust]
- An enabled plugin's hooks run in every agy session, the Master's included [plugins] [R1]; so the Rails live only in `<worker>/.agents/hooks.json`.
- Workspace `.agents/hooks.json` loads and runs when the Worker folder is the only workspace (`--new-project`). [R2]
- It also loads in a plain `agy` started in a folder that is agy's default project (`default-cli-project.json` points at it): the Home's `.agents/hooks.json` ran, and its PreToolUse `deny` reason reached the model word for word. [CH]
- **Hooks are read once, at session start.** Setting `"enabled": false` mid-run changed nothing. [R2]
- PreToolUse/PostToolUse take `[{matcher, hooks: [handler]}]` (`matcher` = regex on tool name; `*` or `""` = all); SessionStart, PreInvocation, PostInvocation, Stop take `[handler]`. Handler: `type: "command"`, `command` (run via `sh -c`, `~` expanded, working dir = folder holding `hooks.json`), `timeout` seconds (default 30). [hooks]
- Hooks run under `--dangerously-skip-permissions`. [R1]
- Env vars from the launch reach hook processes (`GUILD_ROLE`, `GUILD_TICKET`, `GUILD_BASE`, `GUILD_STATE` seen). [R1]
- Plugin hook commands also get `PLUGIN_ROOT` (and `PLUGIN_DATA` if installed). [hooks]

## Payloads (stdin, camelCase JSON)

- Every event: `artifactDirectoryPath, conversationId, cwd, hookEventName, lastUserInput, modelName, transcriptPath, workspacePaths`. No agent name, no Role. [R1]
- PreToolUse / PostToolUse add `toolCall {id, name, args}`, `stepIdx`; PostToolUse adds `error` when the tool failed. [R1] [hooks]
- Stop adds `continuationActive, error, executionNum, fullyIdle, terminationReason`. A normal finish is `NO_TOOL_CALL`. [R1] Other documented reasons: `MAX_INVOCATIONS`, `ERROR`, `USER_CANCELED`. [hooks]
- Stop also fires mid-run: when a turn ends while a background task the Worker started still runs, Stop comes with `terminationReason: NO_TOOL_CALL` and `fullyIdle: false`, and the Worker carries on once the task ends. Only the last Stop had `fullyIdle: true`. [H-01]
- `cwd` is the session's first workspace, which need not be the launch folder (see Projects). [R1]

## Tool names and arg keys (seen in real payloads) [R1]

- `read_file {Path, StartLine, EndLine}`
- `edit_file {Path, Target, Replacement}`
- `run_command {CommandLine, WaitMsBeforeAsync}`
- Agent `tools:` list: omit it and the agent gets a small read-only set; full grant `[read_file, edit_file, write_file, run_command, manage_task, search_web]`. [migrate]

## Hook answers (stdout JSON)

- **PreToolUse needs a `decision`.** `{}` is read as deny: every tool was blocked. `allow` approves without asking; `deny` blocks and its `reason` reaches the model word for word. Also `ask`, `force_ask`. [hooks] [R1]
- Under the `AGENT_PERMISSION_PRESET_TURBO` permission preset, `ask` let `run_command` and a file write run with no prompt, as that preset does anyway. [CH] (Under a stricter preset: see Unconfirmed.)
- **PostToolUse: `injectSteps` is ignored.** Docs expect `{}`; findings returned there never reached the model. [hooks] [R2]
- **PostInvocation delivers `injectSteps`** (`[{systemMessage: {systemMessage: "<text>"}}]`); the model quoted it word for word. Runs after a turn's tool calls, before the next model call. SessionStart and PreInvocation accept `injectSteps` too. [hooks] [LN]
- Stop: `{"decision":"continue","reason":…}` blocks the stop and re-enters the loop with the reason as a system message; anything else lets it stop. `continuationActive` is `true` inside such a continuation. [hooks]

## Agents, plugins, skills

- A folder under `~/.gemini/config/plugins/` is discovered and enabled by default; `agy plugin disable <name>` switches it off; state in `~/.gemini/config/config.json` `plugins.<dir>.enabled`. [plugins]
- Plugin agents: `<plugin>/agents/<agent>.md`, YAML frontmatter (`name, description, tools, mainAgent, subagent`) then the system prompt. [plugins] `plugin/SKILL.md` "Step 3"
- `agy --agent builder` starts a plugin agent; plugin agents are listed without a prefix. [R1]
- Skills: `skills/<name>/SKILL.md`, frontmatter `name` and `description` required; the description decides activation. [skills] `skills.json` `{"entries":[{"path":…}]}` scans each entry one level deep; global config allows absolute paths. [json]
- `disable-model-invocation: true` skills are not listed to the model (agy's own `native_swarm` ships with it; the Home's four never appeared in a Worker's list). [R1]
- A Worker saw about 130 skills (global and plugin), a per-turn token cost. [R1]

## CLI and projects

- `-p` (`--print`) takes the prompt as its value: put it last. [help] [R1]
- Without `--new-project`, the session uses `~/.gemini/config/projects/default-cli-project.json`'s folder as first workspace and `cwd`, and the launch folder only second. [R1]
- `--new-project` makes the launch folder the only workspace and the `cwd`, and leaves a project file in `~/.gemini/config/projects/`. [R2] Under `guild run` that folder is the Worker's throwaway copy (see [BW]), so deleting the copy removes it. [BW]
- **agy runs inside `bwrap`** with `/` read-only, a fresh `/tmp`, the Ticket's copy writable and a throwaway copy of `~/.gemini/config` and `~/.gemini/antigravity-cli/{bin,settings.json,installation_id}` bound writable at `~/.gemini`. The desktop login folder `~/.config/antigravity` is hidden from every box since day-4 ticket 17: agy logs in from a file instead (below) [FT]. The project file `--new-project` writes lands in the throwaway copy, so the real `~/.gemini/config/projects/` is untouched. [BW]
- agy's shell tool writes a helper script into `~/.gemini/antigravity-cli/bin/` before every command: with that folder read-only every shell command fails ("failed to write agentapi script … read-only file system"), file edits still work. [BW]
- Inside the box, shell writes outside the writable binds fail with "Read-only file system" (`touch $HOME/…`, `touch <Home>/state/…`); the Worker hooks fire as usual (guild run from the read-only Home), but guild's state folder must be bound writable (`GUILD_STATE`). [BW]
- `--settings '<json|path>'` applies settings for that session only, never saved. [help] [SB]
- **Remote (cloud) agents are interactive only.** `agy --remote-agent -p …` exits 2 with `--remote-agent does not support --print yet` (agy 1.5.18, 2026-11-27), so the Runner cannot start one headless. A remote session works on a remote project (cloned from GitHub), not the local folder. [RA]
- A remote agent starts in an empty VM (`/home/antigravity`, 2 CPUs, 7 GB) with gh, node and python, and clones what it needs. It pushes with plain `git push` through its github skill's `gh` launcher, but only after the Master installs the Antigravity for GitHub app on the repo and attaches the repo to the remote project's Resources; before that, push is HTTP 403. The agent never needs a token in chat. An `agy` message starting with `!` in a remote session is sent to the model, not run. [RA]
- **A script can start a remote agent with no human, through a terminal it owns.** `agy --remote-agent --model <m> --prompt-interactive '<prompt>'` under a pseudo-terminal asks "Do you trust the contents of this project?" once per folder (Enter accepts), then runs the prompt remotely; a one-word reply came back in about 40 s, read from the screen. There is no machine-readable output, so the end of a Worker must be judged from outside (a pushed branch), not the screen. [DR]
- **A Cloud Worker pushed a branch with no human.** Started that way with `--mode auto` and Flash Low on herald, it cloned, branched, committed and pushed `guild/probe-01` with no permission question; the branch was on GitHub 77 s after start, the commit authored `Antigravity <noreply@github.com>`, and its reply was the asked-for word. The repo was at `/home/antigravity/<owner>/<repo>` in the VM. Two sessions started 2 s apart (`guild/probe-02`, `guild/probe-03`) both pushed (61 s and 77 s), each branch holding only its own one-file commit: no sign of a shared working tree. Both report hostname `devbox` and the same folder path, so that alone does not prove separate VMs. [DR]
- **A remote agent's screen, once ANSI codes are stripped** (a full-screen UI that redraws; a spinner line like `⣯  Running command... 1s` repeats many times). Each shell command shows exactly once, as `● Running (<command>) (ctrl+o to expand)`: three `git status --short` calls gave exactly three such lines, so redraws do not repeat it; after a run of commands agy also prints a summary, `4 commands (git status --short ×3 · ls) (ctrl+o to expand)`. No `Ran (` line was seen. [SC]
- **A remote agent waiting for input is told by its footer.** While it works, the footer line under the input box reads `esc to cancel  remote · <project> · <model>`; once it has replied and waits, it reads `? for shortcuts` directly followed by `remote · <model>`, and the screen goes quiet (164 bytes in the last minutes after its reply). The same `? for shortcuts` footer shows briefly at start, before the prompt is taken. [SC]
- **Inside the Box, an interactive agy shows first-run welcome pages** before taking the prompt, every time (it first says it is not signed in, signs in from the Guild login file, then runs the welcome): "Welcome to Antigravity CLI!", "Choose your color scheme:" with a list, `[Next]`, footer `↑/↓ Navigate · enter Confirm`. Copying `jetski_state.pbtxt` (which records `post_onboarding` steps) into the throwaway `~/.gemini` did not stop it; what it keys on is probably something the Box hides on purpose (the desktop keyring, `~/.config`). Headless `agy -p` (local Workers) never shows it. The Cloud Adapter answers each `[Next]` page with Enter, at most 6. [PR]
- **The welcome's last page is a data-sharing consent**: `> [x] Yes, I agree to help improve Antigravity CLI by allowing Google to collect and use my Interactions data`, ticked by default, then `[Previous]      [Done]`, footer `Toggle`. Space toggles the box (agy redraws only the mark: `ESC[9;6H ]` unticked, then `\b\bx]`, `\b\b ]`); Tab focuses `>  Previous`; Right focuses `>  Done`; Enter confirms. The Master chose to opt out (2026-11-28): the Cloud Adapter (`cloud-consent.ts`) presses Space until it sees ` ]`, then Tab, Right, and Enter only with Done focused and the box unticked. [PR]
- **In a real Worker session agy shows a running command as a status line it redraws in place**: `● [23:38:15] backend/.venv/bin/pytest tests/backend/test_dependenci... running` (the time is when it started; long commands are cut with `...`). A minutes-long command (`./verify`) leaves its line many times in the raw output, so the first looping check (counting `● Running (<command>)` lines, [SC]) stopped a healthy Worker at its first checkpoint (`same command repeated: node verifier/verify.ts`). Commands are now counted once per start time. [PR]
- **Each Project needs its own Antigravity remote project, named with `--project`.** Without it, `agy --remote-agent` opens "this machine's default remote project", but a Worker's throwaway `~/.gemini` forgets which one that is, so every run made a new "CLI Project (<machine>)" with no repo resource, and the Worker's push got `HTTP 403 Permission … denied`. The Master made one remote project per Project (same names), each with its GitHub repo as a resource; `cloudProject` in the private `state/projects/<project>.json` names it. [PR]
- **A remote project's Setup script** (Project settings → Environment) is a bash script run in the cloud machine after the repos are cloned, saved as `/home/antigravity/env-setup.sh`, with its output in `env-setup.log` and exit code in `env-setup.exit`; repos are under `/home/antigravity/<owner>/<repo>`. The machine has Python 3.12.3 (herald pins 3.14: the script installs it with `uv` and runs the repo's own `./setup` with it), Node with npm 12, and `/usr/bin/google-chrome`. A check chat read the new log after the script was changed and saved. [PR]
- **Closing the local agy client does not stop the remote agent.** H-22's checkpoint stop killed the client at 20 minutes with nothing pushed; the agent on the cloud machine kept going, finished, and pushed `guild/H-22` (test commit first, then the feature) after the Runner had Blocked the Ticket. The Adapter now presses Esc ("esc to cancel" in agy's footer) and waits 3 s before closing the client; Confirmed by a probe on 2026-11-29 03:06: after Esc the screen showed `⎿  Interrupted · What should Antigravity CLI do instead?` and the footer turned from `esc to cancel` to `? for shortcuts` (idle) within the 3 s, before the client closed. [PR]
- **On a hard Ticket a Cloud Worker may not push for 20 minutes**: H-22's agent explored, thought for 4.5 minutes and ran ~50 commands before its first push. The prompt now asks for the failing Seam test as the first push, within 10 minutes. [PR]
- **`agy acp` (Agent Client Protocol over stdio) is headless but local only.** It has no remote-agent flag; `initialize` and `session/new` show no remote option (sessions run on this machine; models, modes `default | accept-edits | plan`, and `loadSession`, `resume`, `list`). [DR]
- **`agy remote-control` works the other way round:** it registers this machine so its local CLI sessions can be driven from elsewhere; it does not start remote agents. Not started in the check. [DR] [help]
- **`--sandbox` is not applied to unattended Workers.** With `--dangerously-skip-permissions` (with or without `allowNonWorkspaceAccess: false`, `toolPermission: "proceed-in-sandbox"`), `touch $HOME/…` succeeded and `/proc/self/status` showed `NoNewPrivs: 0`. Without skip-permissions, headless agy refuses every command that needs a permission prompt. [R2] [SB]

## agy login from a file (day-4 ticket 17) [FT]

- With `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`, agy reads its login from `$HOME/.gemini/antigravity-cli/antigravity-oauth-token` (openat O_RDONLY), and also reads `$HOME/.config/antigravity/credential-user-scope` (17 bytes in the Master's real folder). [FT]
- With no token file, agy prints `Waiting for authentication (timeout 60s)...`, and after 60 s `error: authentication failed or timed out`. [FT] adapters/agy/login.ts reads that line (anchored at a line start) as an expired or missing login.
- The binary has the cliFileTokenStorage auth type (SaveToken, updateStoredToken): agy may try to rewrite the token on refresh. [FT] Even so, a Builder (Flash Low, 15 turns) and a Reviewer (Hydrogen Medium) both logged in and worked with the token and `credential-user-scope` bound read-only, `/run/user/<uid>` hidden (no keyring or session bus), in their own PID namespace. [P5]
- The Reviewer's final message lands in `worker.log` as plain text, after a line of file links; Hydrogen filled the output template given in its prompt exactly, outside any code block. [P5]
- Guild's Workers get a read-only copy of the login files, bound after the writable `~/.gemini` (adapters/agy/worker.ts); the switch is set in agy's environment, and boxEnv exempts that one name from the TOKEN filter.

## Shared installs and bwrap read-only mounts (IB.1) [IB]

- **Installed folders and deciding files:** herald's `./setup` creates `backend/.venv/`, `backend/herald_backend.egg-info/`, `frontend/node_modules/`, and `verifier/node_modules/`. The files whose hash decides them are: backend: `backend/pyproject.toml` (and optional `backend/requirements.txt`), `.python-version`; frontend: `frontend/package.json` and `frontend/package-lock.json`; verifier: `verifier/package.json` and `verifier/package-lock.json`.
- **Relocated virtual environment & console scripts:** When `.venv` is moved to a store and bound read-only into a fresh clone at `run/backend/.venv`, console scripts (`backend/.venv/bin/pytest`) fail with `execvp: No such file or directory` because their shebang hardcodes the original build path (`#!/home/.../build/backend/.venv/bin/python3`). Both fixes work: (1) `backend/.venv/bin/python3 -m pytest` executes properly at the new path, and (2) binding the store folder also at its original build path in `bwrap` (`--ro-bind <store> <build_path>`) makes console scripts work without modifying test scripts or callers. Empty directory mount points (`mkdir -p`) must exist in the target worktree before binding.
- **Writes inside node_modules or venv during execution:** Neither `node_modules` nor `.venv` is written to during `./verify` (both remain read-only without errors; no `.cache` or `.vite` written inside `node_modules`). Python writes `__pycache__` and `.pyc` files into the project worktree (`backend/app/**/__pycache__`, `tests/**/__pycache__`), not `.venv`; these can be disabled with `PYTHONDONTWRITEBYTECODE=1` or `sys.dont_write_bytecode = True`. TypeScript writes incremental build info to `frontend/tsconfig.tsbuildinfo` (disabled or redirected via `tsBuildInfoFile` in `tsconfig.json`).
- **Benchmark timings:** In `~/guild-work/probe-ib1` (ext4), `./verify` with pre-built shared installs bound via `--ro-bind` inside `bwrap` ran in **1m 42.6s** (102.6s), compared to **2m 14.3s** (134.3s) for a standard sequential `./setup && ./verify` run (setup alone took ~24s).

## tasks-axi (the Backlog tool) [T06]

- Flags go after the command. Pass `--file` (or env `TASKS_AXI_FILE`) on every call, or it picks up a `.tasks.toml` or `backlog.md` from the cwd.
- Titles are one line; full text goes in `--body`. `--kind` and `--repo` are free-form, never validated. `add` of an existing id is a no-op (`already: true`).
- Output is TOON; `--json` only on mutations (`list --json` is rejected). Held and blocked items list as `queued`: ask `--fields held,blocked`.
- `tasks-axi setup hooks` edits `~/.claude`: never run it.

## Unconfirmed

- Whether agy needs `credential-user-scope` at all (it was bound in [P5]), and whether a read-only token survives a refresh in a run longer than an hour.

- Whether agy runs a Worker's hooks inside the Worker's box (the hooks are its child processes): guild assumes so, and `GUILD_IN_BOX` (set by `adapters/agy/worker.ts`) lets the lint Rails skip a second box on that assumption. To confirm in the Chief's manual agy run.
- Whether PreToolUse `ask` keeps the normal permission prompt under a preset stricter than TURBO, or acts like `allow`. The Chief's Backlog Rail answers `ask`; retest it when the preset changes.
- Whether `.agents/hooks.json` loads when the Worker folder is only the second workspace (run 1's layout). Launch with `--new-project` until tested.
- Hook exit codes: undocumented. A failing hook is assumed skipped (fail-open), so guild always exits 0 with JSON.
- `write_file` and other file-write tool names, and their arg keys: only `edit_file` was seen.
- That agy honours the global `skills.json` entry for the Home's `skills/` (hidden by `disable-model-invocation`, so not yet observable).
- Stop `terminationReason` values other than `NO_TOOL_CALL`: documented, never seen.
- Whether `allowNonWorkspaceAccess: false` blocks file tools (not shell) outside the workspace.
