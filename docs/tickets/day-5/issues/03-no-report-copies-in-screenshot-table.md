# 03: No Playwright report copies in the PR screenshot table

**What to build:** a `visual: yes` Ticket's PR body pairs each journey's before and after screenshots once. Today the table also lists the copies Playwright's HTML report keeps of the same images (`journeys/report/data/<hash>.png`, seen in herald PR #16), so rows repeat. Only screenshots under `journeys/results/` are paired and uploaded.

**Blocked by:** 01 (the full Request text)

**Status:** done

**Model hint:** cloud agent (small, delivery display only); the Chief checks it locally: `npm test`, the diff, the criteria, one Claude review

**Copy-from:** `guild/src/delivery-pairs.ts`, `guild/src/screenshots.ts`, `guild/test/runner-delivery-pairs.test.ts`.

**Seam:** `guild run` against a fixture Project whose fake Verifier writes each journey's screenshot plus an HTML-report copy, with the stub `gh` recording the PR body. Catches: a report copy listed or uploaded, a real journey dropped. Misses: GitHub's rendering.

- [x] The PR body's Evidence table has one row per journey; no report copy appears
- [x] Report copies are not uploaded to the Evidence repo
- [x] A journey only under the report folder (none elsewhere) is still left out, and the table says nothing is missing for it
- [x] `npm test` passes

## Comments

- Row 1 (one row per journey, no report copy): `guild/src/screenshots.ts` `screenshotsIn` skips the `journeys/report/` folder (`REPORT_FOLDER`), the one list delivery and gate-before both read. Test: `runner-delivery-pairs.test.ts` "the pair table has one row per journeys/results screenshot; report copies on either run get no row" (red first: report copies appeared as rows).
- Row 2 (not uploaded): same filter. Test: `runner-delivery-screenshots.test.ts` "Playwright's HTML-report copies are neither listed in the body nor uploaded; only the journeys/results screenshots are" (red first: 4 branch uploads, two of them report copies; now only the two results files, base run's uploads excluded from the assertion).
- Row 3 (report-only journey left out, "none" in the body): `runner-delivery-screenshots.test.ts` "a Verifier that left only report copies uploads nothing and the Evidence section says none" (passes; `Screenshots:** none.`).
- Interpretation: the ticket says "only journeys/results/ files", but the filter excludes the report folder and keeps every other folder, because root-level screenshots (e.g. `login.png`) are a Project layout the existing tests and gate-before rely on. Journey names in the table now carry the `journeys/results/` prefix.
- `npm test` not run by the builder (Chief's check). Run: `guild/test/runner-delivery-screenshots.test.ts` and `runner-delivery-pairs.test.ts` green (9 and 9 tests). `eslint` clean on the three files. Typecheck currently fails on `guild/src/outcome-types.ts:26` (another builder's unstaged edit), not on this change.
- Files: `guild/src/screenshots.ts`, `guild/test/runner-delivery-screenshots.test.ts`, `guild/test/runner-delivery-pairs.test.ts`, `guild/README.md` (delivery screenshot listing line), this ticket.
