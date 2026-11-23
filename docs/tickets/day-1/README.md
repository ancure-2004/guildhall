# Day 1 tickets

Source: `docs/specs/0001-guildhall-pilot.md`, "Build order", Day 1. Read `GLOSSARY.md` and `docs/adr/` 0001-0004 first and use their terms exactly.

Rules for every ticket:
- Day 2+ pieces (Verifier, Runner, Gate, red-on-base, Reviewer, board) are out of scope. Where a ticket needs one, stub it and say so in the ticket's Comments.
- Code is tested only through the `guild` command seam, with the fixture Project and stub Adapter from ticket 02 ("Testing Decisions" in the spec). No real agy calls, no quota.
- Run at most 2 implementers at once (8 GB RAM; trust before parallel).

Graph: 01, 02 start now. 03, 04, 05 after 01. 06 after 02. 07 after 02+04. 08, 09 after 07. 10 after 04+07+08+09. 11 after 03+04+05+06+10. 12 is held for the Master.
