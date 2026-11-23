# guild

The Home's one command (TypeScript on Node 26, no build step). Run it from the Home with `npm exec guild -- --help` (or `./guild/bin/guild.ts --help`); run the whole test suite with `npm test`.

Tests drive `guild` only as a subprocess through `guild/test/harness.ts`: `runGuild`, `createFixtureProject`, `makeDiff` and `stubAdapterWork`.

The Backlog (`guild request add`, `guild today`) lives in the Home's gitignored `backlog/backlog.md`, managed through `tasks-axi` on PATH; set `GUILD_BACKLOG=<file>` to use another file (tests always do).
