# 06: `guild peek <ticket>`

**What to build:** the Master watches one Worker's live log without interfering, at zero tokens (spec stories 58, 60). `guild peek <ticket>` prints the Ticket's current log from `state/runs/<ticket>/` with which Attempt it is on, then follows new lines like `tail -f`, moving to the next Attempt's log when one starts, and stops by itself when the Ticket leaves running (held, Ready, Blocked, done). For a Ticket not running it prints the last Attempt's log and exits.

**Blocked by:** None (can start immediately)

**Status:** done

**Model hint:** cloud agent; the Chief checks it locally: `npm test`, the diff, the criteria, one Claude review

**Copy-from:** `guild/src/runner-status.ts` (reading a run's state), `guild/test/runner-log-stream.test.ts` (how the logs are written).

**Seam:** `guild peek` against a temp Home whose run files a test appends to while it runs. Catches: lines missed or doubled, a new Attempt's log not followed, peek not stopping when the Ticket ends, peek writing anything. Misses: nothing.

- [x] A running Ticket's log is printed and then followed; each new line appears once
- [x] A new Attempt's log is followed, with a line naming the Attempt
- [x] Peek exits 0 when the Ticket leaves running; a finished Ticket prints its last log and exits
- [x] An unknown Ticket is refused in one line; peek never writes under the Home
- [x] `npm test` passes

## Comments

- Criterion 1 (log printed, then followed, each line once): `guild/src/peek.ts` polls the Attempt's worker.log by byte offset, prints only complete lines and holds a partial line until its newline. Test: "a running Ticket's log is printed, then followed: each new line appears once" in `guild/test/peek.test.ts`.
- Criterion 2 (a new Attempt followed, under a line naming it): a higher Attempt number (`lastAttempt`, shared with the board) makes peek print `--- attempt N of <ticket> ---` after the old log is flushed. Test: "a new Attempt's log is followed, under a line naming the Attempt".
- Criterion 3 (exit 0 when the Ticket leaves running; finished Ticket prints its last log): running means the Ticket is in flight in a live Runner (`liveRunner`); the state is read before each drain, so the last lines are printed. Tests: "a Ticket that leaves running ends peek with 0", "a Ticket not running prints its last Attempt's log and exits 0", and "a Ticket with no Attempt yet is said so".
- Criterion 4 (unknown Ticket refused in one line; no writes): `findItem` gives the one-line refusal; peek opens files for reading only. Tests: "an unknown Ticket is refused in one line, and peek writes nothing" (also checks the Home's files are unchanged after a finished-Ticket run).
- Criterion 5: `guild/test/cli.test.ts` `--help` list includes `peek`. `npm test` is not run here (per the build brief); the peek test file (7 tests), cli.test.ts (6), eslint on the changed files pass.
- Files: `guild/src/peek.ts` (new), `guild/src/commands/peek.ts` (new, re-export), `guild/test/peek.test.ts` (new), `guild/src/board-data.ts` (`lastAttempt` exported, no other change), `guild/test/cli.test.ts`.

### Review fixes

- Reads only the new bytes: `peek.ts` streams the range past the offset (`createReadStream`, start to the size seen), not the whole file each tick.
- A log that shrinks below the offset is read again from its start, with a `--- attempt N's log got shorter ...` note line. Test: "a log that gets shorter is read again from its start, with a note line".
- `lastAttempt` moved to `guild/src/run-attempts.ts`, imported by `board-data.ts` and `peek.ts`.
- Doc comment above `peek` now describes the command; `guild/README.md` has a `guild peek` paragraph.
- Not done (later work): a Reviewer's log is not followed by peek.

