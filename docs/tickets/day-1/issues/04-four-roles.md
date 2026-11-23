# 04: Four Roles

**What to build:** the four Roles (Builder, Check-maker, Verifier-keeper, Reviewer), each about 30 lines of instructions plus a machine-readable allowed-files list that ticket 07's Rail will enforce.

**Blocked by:** 01

**Status:** done

**Model hint:** opus

- [x] Each Role is about 30 lines and uses glossary terms only
- [x] Allowed-files lists match spec stories 31-35: Builder can't touch lint config, Checks, the Verifier or Tickets; Check-maker and Verifier-keeper can't touch app code; Reviewer is read-only; no Role can write the Backlog
- [x] Allowed-files lists are data (not prose) that `guild` can read
- [x] Each Role tells the Worker to read the Playbook its Ticket names, and nothing else by default except the Project's own `AGENTS.md` and `GLOSSARY.md`

## Comments

- Format is in `roles/README.md`. Ticket 07 reads `roles/<role>.json` plus `roles/home.json` (Backlog and Home-machinery denies, relative to the Home root).
- Path conventions chosen here, to confirm on Day 2-4: the Verifier lives in `verifier/` or a Project-local `skills/verify-*/` skill; Check rules and shrink-only allowed lists live in `checks/`.
- `pyproject.toml` is not denied to Builders (it also holds dependencies), so ruff config inside it is only caught by the Day 3 no-suppression Rail. Check-makers may edit it.
- Builders may write tests: red-on-base needs new Seam tests from the Builder. Stopping a Builder from weakening existing tests is left to the Gate and Reviewer.
- "Can't hide a product bug by editing the Verifier" (story 33) is only partly a file Rail: locked checks live in the Ticket, which no Role can write. The Gate enforcing them is Day 3.
- "Nothing else by default" was amended: Workers also read the Project's own `AGENTS.md` and `GLOSSARY.md`. Story 77 keeps each Project's language in its own glossary, so a Worker that skips it would use the Home's terms (or none) in that Project; in herald, "Lead" means a sales lead.
