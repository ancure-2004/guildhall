# 03: One file per guild command

**What to build:** today `guild/src/cli.ts` keeps a shared `COMMANDS` list, so every new command edits the same line and parallel Tickets conflict there. Instead each top-level command lives in its own file under `guild/src/commands/`, and `cli.ts` discovers them from that folder. Adding a command means adding one file.

**Blocked by:** 01

**Status:** needs-triage

**Model hint:** opus

- [ ] `guild/src/commands/<name>.ts` per top-level command; `cli.ts` has no list of commands
- [ ] `guild --help` lists every command, sorted by name, as before
- [ ] A test proves a command file is picked up without touching `cli.ts`
- [ ] Existing tests pass unchanged; tests only through the `guild` seam

## Comments
