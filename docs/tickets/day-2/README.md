# Day 2: herald Verifier

Source: `docs/specs/0001-guildhall-pilot.md`, stories 79-80, and a grilling with the Master on 2026-11-24. Read `GLOSSARY.md` (Verifier, Evidence, Feature map) and ADR 0002 first.

## Decisions so far

- **Who builds:** the Chief, in Claude Code, in small steps. Each step is done by a Haiku subagent and checked by the Chief, then explained to the Master in plain words. The next step starts only after the Master is satisfied.
- **Exit codes:** 0 = everything passed; 1 = the Worker's change broke something (the Gate answers continue, naming what failed); 2 = the Verifier could not run (busy port, missing dependency, no database), which the Worker can't fix, so the Ticket is Blocked with no retry.
- **Shape:** a `verify` script at the Project root plus a Feature map. No agent-facing verification skill for Day 2; the pstack `create-verification-skill` is used for its method (interview the repo, launch, doctor, drive, evidence, cleanup, prove once), not its output.
- **Live data:** the Verifier always makes its own throwaway database and points the app at it through the environment (the environment wins over the Project's `.env`). It refuses to start (exit 2) if anything points at the live database or the live `.env`.
- **Evidence:** written to a folder named by an environment variable; the Runner points it at the Home's private `evidence/<ticket>/`. Run by hand, it uses a temp folder and prints the path. Never inside the Project repo.
- **Feature map:** one entry per user feature: how a user reaches it, which files make it up, which test proves it. The Verifier runs the tests of features whose files changed first; a feature with no proving test is reported as a gap.
- **Scripts judge, agents write:** the Verifier only runs scripts (Playwright, pytest, tsc). Agents may write new journey tests from the Feature map; they never decide a pass.

## Open

See the grilling's later rounds: realistic data volume, blocking real outbound messages, what runs per Ticket and its time budget, ports from the environment, and the step list.
