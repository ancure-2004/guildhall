# Coding standards

Read by the Reviewer. Judgement calls only: anything a tool can check belongs in lint, not here (ADR 0006: every rule lives at the strongest layer that can hold it).

1. **Change behaviour, change every statement of it.** When a diff alters what something does, the same diff updates every comment, README, Role, Playbook and `AGENTS.md` line that describes the old behaviour.
2. **Glossary terms.** Names in code and docs use `GLOSSARY.md` terms exactly. A new concept gets its glossary entry in the same diff.
3. **agy claims point to the facts.** Code and docs that rely on agy's behaviour point to `adapters/agy/FACTS.md` instead of restating it. A new or changed fact goes there, with its evidence.
