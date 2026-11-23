# 02: `guild` command and test harness

**What to build:** a runnable `guild` command (TypeScript on Node, per the spec's "Language" decision) with its own test suite, and the shared test fixtures every later code ticket uses: a fixture Project (a tiny git repo created per test) and a stub Adapter that "works" a Ticket by applying a canned diff instead of calling agy.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

**Model hint:** opus

- [ ] `guild --help` and `guild --version` run from the Home and exit 0
- [ ] One command runs the whole test suite; a smoke test drives `guild` as a subprocess (the seam) and passes
- [ ] Tests can create a fresh fixture Project and use the stub Adapter without network or agy
- [ ] Minimal dependencies; nothing that needs more than one Node process per test run
