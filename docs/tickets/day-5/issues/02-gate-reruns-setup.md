# 02: The Gate re-runs `./setup` before `./verify`

**What to build:** the Gate never runs a Project's `./verify` on tools a Worker could have changed. Today `./setup` runs once, before the Worker; the Worker can then change what setup installed (for example `node_modules` or the backend's virtual environment) from the shell, and `./verify` runs on that. Before the Gate's `./verify` (and the before run of a `visual: yes` Ticket), the Gate re-runs the Project's `./setup` inside the Box in the Ticket's copy, or proves the installed tools are unchanged since setup and skips it. The full Request (read it with `guild request show`, ticket 01) says which; pick the cheaper one that holds, and say why in the Comments. A failing or hung re-run Blocks the Ticket like a failing first setup.

**Blocked by:** 01 (the full Request text)

**Status:** ready-for-agent

**Model hint:** sonnet, plus a security review (the Box)

**Copy-from:** `guild/src/runner-prepare.ts` (the first `./setup` in the Box), `guild/src/gate.ts` (where `./verify` runs), `guild/test/runner-project-setup.test.ts`.

**Seam:** `guild run` with the stub Adapter against a fixture Project whose `./setup` writes a tool file and whose stub Worker changes that tool file from the shell to make the fake Verifier pass. Catches: `./verify` running on the Worker's changed tools, a re-run outside the Box, a failing re-run not Blocking. Misses: real herald setup time (about a minute per Ticket; noted in the Comments).

- [ ] A Worker's change to what setup installed never reaches `./verify`: the Gate re-runs setup (or proves the tools unchanged) first
- [ ] The re-run is boxed like the first setup, in the Ticket's copy, in the Verifier queue
- [ ] A failing or hung re-run Blocks the Ticket with its last output lines, and no further Attempt
- [ ] A Project with no `./setup` and no fallback is unchanged
- [ ] `npm test` passes
