# guild

The Home's one command (TypeScript on Node 26, no build step). Run it from the Home with `npm exec guild -- --help` (or `./guild/bin/guild.ts --help`); run the whole test suite with `npm test`, which type-checks first (`npm run typecheck`, `tsc` with no emit). Run `npm install` once for the dev dependencies.

Tests drive `guild` only as a subprocess through `guild/test/harness.ts`: `runGuild`, `createFixtureProject`, `makeDiff` and `stubAdapterWork`.

The Backlog (`guild request add`, `guild today`) lives in the Home's gitignored `backlog/backlog.md`, managed through `tasks-axi` on PATH; set `GUILD_BACKLOG=<file>` to use another file (tests always do).

Rails run as `guild hook <event>` (see `guild/src/hook/index.ts`): hook JSON on stdin, one JSON line on stdout, always exit 0. The Rails only police Workers: without the badge `GUILD_TICKET` (set by the Runner at launch) every event answers `{}`, so the Master's own agy sessions and the Chief are untouched. For debugging, `GUILD_HOOK_LOG=<file>` records each Worker hook call (raw input, answer, GUILD_* env) as one JSON line. The Worker's Role comes from `GUILD_ROLE`; without it every file write is denied. After an edit, `guild hook post-tool-use` lints the edited file with the Project's own command from `<project>/checks/lint.json` (`{"command": ["eslint", "--format", "unix", "{file}"]}`; argv, `{file}` relative to the Project root, exit 0 = clean) and hands back terse `file:line` findings; no config, no lint. `guild hook stop` hands the Ticket in `GUILD_TICKET` to the Gate, which refuses (agy `continue`, once) when the checkout changed any file since `GUILD_BASE` outside the Role's allowed files, and records every request in the gitignored `state/gate-requests.jsonl` (`gate requested`, `refused` or `not checked`; set `GUILD_STATE=<dir>` to use another folder). Shell commands naming the Backlog, `.gemini` or `.agents`, or running `tasks-axi` or `agy plugin`, are denied for every Role.

`guild adapter install agy` wires the Home into agy and Claude Code (see `adapters/README.md`); it writes under `$HOME` and prints each change, or `no changes`.
