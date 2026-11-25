# 02: bwrap trial (real agy, one tiny run)

**What to build:** proof that agy runs inside `bwrap` the way ADR 0008 needs, before anything is built on it. A small launch script (kept for ticket 11) starts agy inside `bwrap` in a throwaway git repo: the repo writable, the rest of the filesystem read-only, agy with its own throwaway state folder that still lets it log in, network on. One Flash Low run, run by the Chief with the Master's OK, asks the Worker to edit a file in the repo and to `touch` a file in `$HOME`.

**Blocked by:** none

**Status:** done

**Model hint:** Chief by hand (Flash Low for the Worker; a few minutes of quota)

**Copy-from:** the launch command in `AGENTS.md` (Runner stub) and ticket 12 of Day 1 (how the sandbox was probed).

- [x] agy starts, logs in and finishes inside `bwrap`; the edit in the repo lands
- [x] The `touch` in `$HOME` fails, and nothing in the Home, `~/.gemini` or the agy plugin changed (checked by listing before and after)
- [x] The Worker hooks in the repo still fire inside the box (seen in `GUILD_HOOK_LOG`)
- [x] Nothing left behind: the agy project file and probes deleted
- [x] Findings appended to `adapters/agy/FACTS.md`; if agy can't run inside `bwrap`, stop and ask the Master before going on

## Comments

**Trial, 2026-11-25** (the Chief by hand, the Master's OK, two Flash Low runs in a throwaway repo; facts in `adapters/agy/FACTS.md` under [BW]).

The launch that works (ticket 11 builds it into `guild run`):
```
bwrap --ro-bind / / --dev /dev --proc /proc --tmpfs /tmp \
  --bind <copy> ~/.gemini \
  --bind <worktree> <worktree> --bind <guild state> <guild state> \
  --chdir <worktree> --die-with-parent \
  agy --new-project --agent <role> --model <model> --dangerously-skip-permissions -p "<prompt>"
```
`<copy>` is a per-Worker folder holding copies of `~/.gemini/config` (272 KB) and `~/.gemini/antigravity-cli/{bin,settings.json,installation_id}` (29 MB); the 3.3 GB of old conversations stay out.

- Run 1 bound `bin` read-only: agy logged in and the file edit landed, but every shell command failed, because agy writes a helper script into `bin` first. Run 2 copies `bin` too.
- Run 2: the edit and the commit landed in the repo; `touch $HOME/guild-bwrap-probe` and `touch <Home>/state/bwrap-probe` both failed with "Read-only file system". Afterwards nothing in `~/.gemini/config` or `~/.config/antigravity` was newer than the start, no new file in `$HOME`, no probe anywhere, and the real `~/.gemini/config/projects/` kept its 2 files (the new project files went to the copy).
- Hooks fired inside the box: 6 PreToolUse (all allow), 6 PostToolUse, 7 PostInvocation, 1 Stop; the Gate recorded `gate requested`.
- **For ticket 11:** guild's state folder must be writable inside the box, so the Runner gives each Worker its own `GUILD_STATE` folder (never the Home's whole `state/`, which holds Tickets) and reads the Gate's records from it afterwards. The copy of `~/.gemini` is per Worker and deleted when it ends, which also replaces deleting the agy project file.
