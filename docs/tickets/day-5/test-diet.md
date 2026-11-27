# Test diet A: what the safe-door lint rules make redundant

Written by ticket 08. **Nothing here is deleted yet**: the Master approves this list first (ticket 09).
Rules added (`eslint-doors.js`, examples in `checks/door-rules.test.ts`): `guild/git-door` (git only through
`guild/src/git-safe.ts`), `guild/process-door` (child processes only through the exec and Box modules) and
`guild/gh-door` (`gh` only from `guild/src/delivery*.ts`). Times are from one run of each file on this machine
(wall time of the test, one Runner setup each); the suite runs in 4 shards, so wall-clock savings are about a quarter.

## What the rules do not replace

The rules check where a program is started, not how it behaves. The tests that plant a hostile `.git`, a filter, a hook or a
login helper and then watch that nothing runs (`runner-box-escapes`, `runner-delivery-trust`, `runner-git-copy`,
`runner-gate-git-guard`) test the hardening inside `git-safe.ts` and the Box, which no lint rule sees. Their names say
"the Runner runs no git in the copy"; the rule now makes the first half of that sentence a lint fact, but the proof
that the hardening works stays a test. Not proposed for removal.

## A. Redundant now (trim)

| File | Test | Covered by | Saves |
|------|------|------------|-------|
| `guild/test/runner-delivery-trust.test.ts` | "the Runner never merges: gh is never asked to, and no code in the Runner names a merge": only its last assertion (the `calls` scan, "gh is called from the delivery and Landed modules only"). The rest of the test stays: `ghCalls` equals `pr create` and the no-merge scan are not lint rules. | `guild/gh-door` (the Landed modules `landed.ts` and `landed-evidence.ts` are on its allowed list, which the scan also names) | 3 lines; no time |

That is the only test the three rules make redundant. The old scan also lists exactly the allowed modules, so it
would fail whenever the allowed list shrinks: another reason to drop it.

## B. Tests that repeat one scenario (merge)

Each merge keeps every assertion; it only shares one Runner setup (queue, copy, Gate) between them.

| Merge | Into | Why they repeat | Saves (est.) |
|-------|------|-----------------|--------------|
| `runner-box-escapes.test.ts`: "a process a Seam test starts in its own session is gone when the step ends" and "a process that leaves its group without a new session (bash -m) is gone when the step ends" | one test, one Seam test that starts both processes, two marker files | same step, same "no process outlives its step" claim, two ways to escape | ~7 s |
| `runner-gate-git-guard.test.ts`: "a Seam test that plants a hook in its own copy's .git/hooks writes only that copy" and "a Seam test that runs git config core.hooksPath changes only its own copy's config" | one test, one Seam test doing both, both Master's-copy checks at the end ("a Seam test that commits still passes inside the box" stays alone: it must run with config untouched) | the same claim: a Gate step's git writes stay in its own copy | ~4 s |
| `runner-box-escapes.test.ts`: "a rewrite of the copy's .git to a fake git dir never runs its fsmonitor command" and "a rewritten .git whose commondir leads to another repo" | one test, two Seam tests (one Attempt each, `attempts: 2`) | both plant a fake git dir in the copy and check the Runner ran no git there | ~2.5 s |
| `runner-box-escapes.test.ts`: "variables named like *_KEY, *_DSN, DATABASE_URL, ..." and "variables named like *_PAT, *_COOKIE, *_SESSION, npm_config__auth and NPM_TOKEN" | one test over the union of the variable names | the same filter, two name lists | ~2.5 s |
| `runner-git-copy.test.ts`: "on a drive that keeps no executable bit ... a file showing executable is not a change" and "where the drive keeps the executable bit, a file made executable outside the Role's files is still refused" (with "a changed file's mode alone is reported" as a possible third) | one test with two Tickets' worth of cases only if the fixtures allow; otherwise leave as is | one mode-bit rule from two sides | ~2 s |

Not proposed: the `variant` loops in `runner-git-copy.test.ts` (no origin, local bare origin: different clone paths),
the three refusals in `runner-delivery-trust.test.ts` (force-added file, changed content, uncommitted change: three
different Gate checks), and `runner-delivery-trust` "a copy whose .git was rewritten ..." (the push side of the
fake-git scenario; it runs a different code path from the two merged above).

## Totals

- Tests removed outright: 0 (one assertion trimmed, section A).
- Tests merged: 8 into 4 (the first four rows of section B), plus the optional fifth row (2 or 3 more into 1).
- Estimated time saved: about 16 s of test time for the four firm merges, 18 s with the optional one (about 4 to 5 s of wall clock on 4 shards).

The honest reading: the three rules are a safety gain far more than a test-time gain. The large savings in the Day 5 plan
have to come from elsewhere (ticket 09 and the Runner test setup cost), not from these rules.
