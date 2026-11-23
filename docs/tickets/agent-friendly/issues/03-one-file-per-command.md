# 03: One file per guild command

**What to build:** today `guild/src/cli.ts` keeps a shared `COMMANDS` list, so every new command edits the same line and parallel Tickets conflict there. Instead each top-level command lives in its own file under `guild/src/commands/`, and `cli.ts` discovers them from that folder. Adding a command means adding one file.

**Blocked by:** 01

**Status:** done

**Model hint:** opus

- [x] `guild/src/commands/<name>.ts` per top-level command; `cli.ts` has no list of commands
- [x] `guild --help` lists every command, sorted by name, as before
- [x] A test proves a command file is picked up without touching `cli.ts`
- [x] Existing tests pass unchanged; tests only through the `guild` seam

## Comments

- Each file in `guild/src/commands/` default-exports its Command; today's four re-export the existing objects from `backlog.ts`, `hook/index.ts` and `adapter.ts` (the array in `backlog.ts` became `requestCommand` and `todayCommand`). A file whose default export isn't a Command named after it makes `guild` fail with a message naming the file. `--help` now lists commands sorted by name.
