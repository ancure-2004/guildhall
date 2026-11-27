# 06: `guild peek <ticket>`

**What to build:** the Master watches one Worker's live log without interfering, at zero tokens (spec stories 58, 60). `guild peek <ticket>` prints the Ticket's current log from `state/runs/<ticket>/` with which Attempt it is on, then follows new lines like `tail -f`, moving to the next Attempt's log when one starts, and stops by itself when the Ticket leaves running (held, Ready, Blocked, done). For a Ticket not running it prints the last Attempt's log and exits.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

**Model hint:** cloud agent; the Chief checks it locally: `npm test`, the diff, the criteria, one Claude review

**Copy-from:** `guild/src/runner-status.ts` (reading a run's state), `guild/test/runner-log-stream.test.ts` (how the logs are written).

**Seam:** `guild peek` against a temp Home whose run files a test appends to while it runs. Catches: lines missed or doubled, a new Attempt's log not followed, peek not stopping when the Ticket ends, peek writing anything. Misses: nothing.

- [ ] A running Ticket's log is printed and then followed; each new line appears once
- [ ] A new Attempt's log is followed, with a line naming the Attempt
- [ ] Peek exits 0 when the Ticket leaves running; a finished Ticket prints its last log and exits
- [ ] An unknown Ticket is refused in one line; peek never writes under the Home
- [ ] `npm test` passes
