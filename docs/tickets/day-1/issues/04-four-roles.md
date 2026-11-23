# 04: Four Roles

**What to build:** the four Roles (Builder, Check-maker, Verifier-keeper, Reviewer), each about 30 lines of instructions plus a machine-readable allowed-files list that ticket 07's Rail will enforce.

**Blocked by:** 01

**Status:** ready-for-agent

**Model hint:** opus

- [ ] Each Role is about 30 lines and uses glossary terms only
- [ ] Allowed-files lists match spec stories 31-35: Builder can't touch lint config, Checks, the Verifier or Tickets; Check-maker and Verifier-keeper can't touch app code; Reviewer is read-only; no Role can write the Backlog
- [ ] Allowed-files lists are data (not prose) that `guild` can read
- [ ] Each Role tells the Worker to read the Playbook its Ticket names, and nothing else by default
