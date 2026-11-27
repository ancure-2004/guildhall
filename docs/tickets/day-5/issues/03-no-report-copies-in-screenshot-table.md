# 03: No Playwright report copies in the PR screenshot table

**What to build:** a `visual: yes` Ticket's PR body pairs each journey's before and after screenshots once. Today the table also lists the copies Playwright's HTML report keeps of the same images, so rows repeat. Read the full Request with `guild request show` (ticket 01) for the paths seen in herald PRs #15 and #16. Screenshots under a report folder are left out of the pairs and the upload.

**Blocked by:** 01 (the full Request text)

**Status:** ready-for-agent

**Model hint:** cloud agent (small, delivery display only); the Chief checks it locally: `npm test`, the diff, the criteria, one Claude review

**Copy-from:** `guild/src/delivery-pairs.ts`, `guild/src/screenshots.ts`, `guild/test/runner-delivery-pairs.test.ts`.

**Seam:** `guild run` against a fixture Project whose fake Verifier writes each journey's screenshot plus an HTML-report copy, with the stub `gh` recording the PR body. Catches: a report copy listed or uploaded, a real journey dropped. Misses: GitHub's rendering.

- [ ] The PR body's Evidence table has one row per journey; no report copy appears
- [ ] Report copies are not uploaded to the Evidence repo
- [ ] A journey only under the report folder (none elsewhere) is still left out, and the table says nothing is missing for it
- [ ] `npm test` passes
