Role files: one short file per Role (Builder, Home builder, Check-maker, Verifier-keeper, Reviewer), with its instructions and allowed files. The Home builder builds Guildhall itself in a copy; its `home-builder.json` denies the guard files (Roles, Playbooks, lint config, hooks, Checks, ADRs, settings, `./verify`, `./setup`, `scripts/`, the package files).

## Allowed files (read by the PreToolUse Rail)

- `<role>.md` is the Role's instructions; `<role>.json` is its allowed files: `{ "role", "allow": [glob], "deny": [{ "glob", "reason" }] }`.
- Globs are relative to the Project root, use `/`, match dotfiles, and `**` crosses folders (`**/x` also matches `x` at the root).
- A write is allowed only if it matches an `allow` glob and no `deny` glob. The first matching `deny` gives the one-line reason; a path that matches no `allow` glob is denied as outside the Role. An empty `allow` means read-only.
- `project.json` holds `deny` entries relative to the Project root that apply to every Role, checked before the Role's own `deny`. It denies `.agents/hooks.json`, the Worker hooks file `guild adapter worker-hooks` writes into each Worker's folder, `.github/**` (a workflow runs with the repo's secrets once the branch is pushed; a Ticket that needs CI changes is out of scope for a Worker) and `.gitmodules`.
- `home.json` holds `deny` entries relative to the Home root; they apply to every Role, on top of the Role's own lists. It denies the Backlog and the Home's own machinery (`roles/`, `playbooks/`, `guild/`, `adapters/`, `skills/`), since the Home is built in Claude Code during the pilot (spec "Who builds").
