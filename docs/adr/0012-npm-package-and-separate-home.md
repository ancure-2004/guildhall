# Distribute Guildhall as an npm CLI package separate from the Master's Home

Guildhall's engine is currently coupled to a single combined repository where `HOME_ROOT` is hardcoded to the source repo root and executed as raw `.ts` files. We decided to split the Guildhall engine - published as the npm package `guildhall-cli` (binary `guild`, compiled JS in `dist/` targeting Node >= 22 LTS) - from the Master's personal **Home** folder (created by `guild init`), so users can install and upgrade the CLI cleanly without mixing engine code with private files.

## Considered Options

- **GitHub template / `git clone` of a combined repo**: Rejected because upstream updates cause merge conflicts, setup friction is higher, and it is easy to leak private files on a public fork.
- **Keeping Roles, Playbooks, and Skills hidden inside `node_modules/` with an eject command**: Rejected because it conflicts with ADR 0001's plain-files-you-own philosophy; copying starter files on `guild init` with selective `guild sync` keeps them transparent and directly editable.
- **Standalone native binaries or Homebrew at v1**: Deferred because target Linux and macOS developers already have git and Node.js; npm plus GitHub Releases covers v1.

## Consequences

- Engine code (`PACKAGE_ROOT`) is decoupled from the active Home (`HOME_ROOT`, resolved via `GUILD_HOME` -> walk up for `guild.config.json` -> `~/.config/guildhall/home`).
- `npm update -g guildhall-cli` updates the engine cleanly without touching the Master's files; `guild sync [roles|playbooks|skills|standards|all]` pulls optional starter updates.
- Contributors and the creator dogfood unreleased `main` changes immediately via `npm link` against a separate Home folder without waiting for an npm release.
- The Fingerprint alarm hashes both `PACKAGE_ROOT` and the active Home's `roles/`, `playbooks/`, and `guild.config.json`.
