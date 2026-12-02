---
name: guild-tickets
description: Turn a Request, spec or plan into a Parent Ticket and its child Tickets that pass `guild ticket add` and the Gate the first time. Use whenever the Chief writes, splits, rewrites or retries Tickets in the Home.
---

# Guild Tickets

Break planned work into one **Parent Ticket** and its child **Tickets** (spec 0003, ADR 0011), written so a Worker never spends an Attempt on a planning mistake.

Day 6 lost most Attempts to three planning mistakes. This skill exists to stop them:

1. **Forbidden files.** The Ticket's `touches:` named a file the Role denies, a lint door file, or a file near the 450-line limit. The Worker stopped correctly, or the Gate refused, and the Attempt was gone.
2. **Weak Seams.** The Worker wrote a test that matched the code it wrote, not the behaviour that mattered. It passed, and it caught nothing.
3. **Tickets too big.** The Worker hit the turn limit with work half done.

Every step below exists for one of these three. Do not skip the pre-flight (step 5).

## 1. Gather context

- Read the Request (`guild today`), the spec or plan it points to, and the ADRs in the area.
- Read the Project's card (`cards/<name>.md`), its `AGENTS.md` and `GLOSSARY.md`. Use the Project's terms inside the Project and the Home's terms in the Home.
- Pull the Master's copy to `origin/main` first (`git -C ~/guild-work/projects/<name> pull --ff-only`) so the code you read is up to date (when adding a Worker Ticket, `guild ticket add` also fetches `origin` before checking `origin/main`).
- If the Project has never had a Ticket, run `guild project check <name>` (boxed `./setup` and `./verify`) before writing any.

## 2. Explore the code

Find the files the work touches and the existing file that shows the pattern to follow (Copy-from). Look for a prefactor that makes the change easy; make it its own child, first.

## 3. Draft the children (vertical slices)

Each child is a tracer bullet: a narrow but complete path, verifiable on its own, with **blocked by** links to the children it needs first. Wide mechanical changes go expand, migrate in batches, contract (one child each).

Then cut each child to these limits. **A child that breaks any of them is split, not sent:**

| Limit | Value |
|---|---|
| Kind of work | one: `build`, `tests`, `docs` or `refactor` |
| New source files | at most 1, plus its test |
| Files touched | at most 3 (README lines aside) |
| Acceptance criteria | at most 5 |
| Code written | about 250 lines |
| Behaviours in the Seam | one main behaviour, its edge cases included |

Rough turn guide: reading the area ~15 turns, writing the test ~15, code ~25, fixing to green ~15, committing ~5. If a child needs more than ~80, split it.

**Decide who builds each child.** It is `who: chief` when any of these is true:
- it changes the Runner (`guild/src/runner/*.ts`, Runner steps). The Box cannot start inside the Gate's Box, so a Worker can never pass the Gate on it;
- it touches a file the Role denies (Roles, Playbooks, hooks, checks, lint config);
- it touches a lint door file or adds a call that only a door may make (see step 5);
- it changes the Gate (`guild/src/gate/*.ts`);
- it is delivery work (`guild/src/delivery/*.ts`) or needs live credentials or a real outside service.

List the Chief's children in the Parent Ticket too, so the whole piece of work is visible.

## 4. Write the Seams (the part that decides if the Ticket is worth anything)

A Seam is the test the Gate runs to decide pass or fail. It is written by the Chief in the Ticket and built by the Worker first. A weak Seam passes, and a broken feature is merged.

For each Seam, write down:

1. **The test file** (new; it must not exist on `main`) and the command in `seam-tests:`. In the Home, place tests in `guild/test/<domain>/` (`cli`, `cloud`, `rails`, `gate`, `delivery`, `runner`).
2. **The behaviour, in concrete inputs and outputs**: the exact command, input, file or screen text, and the exact exit code, output line or file content expected. Not "handles errors": "a fake that exits 4 with `x` makes `guild run` end the Ticket Blocked with `cloud: x`".
3. **At least one negative case**: the input that must *not* trigger the behaviour (the busy Worker that must not be stopped, the valid Ticket that must not be refused).
4. **One line: what it catches**, meaning the real failure this test would see in production. If you cannot name one, the Seam is not worth having.

Rules for every Seam:
- **It goes through the real entry point**: the `guild` CLI or the Adapter as a process, or the Project's public surface. Home tests never import `guild/src` or `adapters/`. A test that calls the helper it is testing proves only that the helper agrees with itself.
- **Red on base**: it must fail on `main` for the right reason (missing behaviour, not a typo or a missing fixture). Set `red-on-base: yes`.
- **Use real shapes**: copy real outputs (from `adapters/agy/FACTS.md`, real logs, real API responses) into fakes. Never invented ones.
- **Timing**: tests run again inside `./verify` alongside the whole suite, much slower. A test that expects *no* stop or *no* timeout gives itself wide margins (Cloud Adapter: a 5000 ms test checkpoint interval). A fake must print or push what it needs before the first check can fire.
- **Ask the Seam test**: "If the Worker wrote the laziest code that passes this, would the feature work?" If not, add the case that forces it.
- Never ask the Worker to report something a script can check. Make it a Seam or a Verifier check.

The Master approves the Seams and locked checks before any Worker starts.

## 5. Pre-flight: check every Worker child before `guild ticket add`

`guild ticket add` refuses most of these for free, but check first so the Ticket is right the first time. For each file in `touches:`:

| Check | How | If it fails |
|---|---|---|
| Role allows it | `roles/<role>/<role>.json` `deny` globs (Home: `home-builder/home-builder.json`; Projects: `builder/builder.json`) | Move that change into a `who: chief` child |
| Not a lint door file, and no door call added | `eslint-doors.js` `DOORS`: `git` runs only through the git door, `gh` only from `delivery/*.ts`, child processes only through the process door, durable writes only through their owner. Each door's `allowed` list is capped | `who: chief`, or call the door module that already owns the step |
| Under 420 lines on `main` | `git -C ~/guild-work/projects/<name> show origin/main:<file> \| wc -l` (`wc -l` counts blanks and comments while ESLint's 450-line cap skips them, so `wc -l` is a conservative upper bound) | Prefactor child first (split the file), or `who: chief` |
| Seam test file absent on `main` | `git -C ~/guild-work/projects/<name> cat-file -e origin/main:<file>` must fail | Pick a new file name |
| Copy-from file exists | same, must succeed | Pick a real file, or write `none: <reason>` |
| No overlap with a running or queued child | compare `touches:` | Add a **blocked by** link; the Runner also keeps them apart |
| Every file the work will need is in `touches:` | include the README, the test, and the module that wires it in | Add it, or recut the child |

Also check the Ticket as a whole: one Role, one Playbook, a model hint, `kind`, `parent`, and the size limits from step 3.

## 6. Quiz the Master

Show the breakdown as a numbered list. For each child: id, title, who, blocked by, files touched, its Seam in one line and what it catches. Ask:
- Does the size feel right? Should any child be split or merged?
- Are the Seams catching the right thing?
- Are the blocked-by links right?

Iterate until the Master approves.

## 7. Write and add

Files go in `~/guild-work/state/tickets/<project>/` (private). Use short, readable lowercase word-based Ticket IDs (e.g., `auth-fix`, `auth-fix.1`, `auth-fix.2` or `cloud-checkpoints.1`) instead of cryptic letter codes like `C3.1` or `H-24` (`guild` accepts `[A-Za-z0-9.-]`, no `..`). Add the Parent first, then children in dependency order:

```
guild ticket add ~/guild-work/state/tickets/<project>/<slug>.md      # parent Issue, never run
guild ticket add ~/guild-work/state/tickets/<project>/<slug>.1.md    # sub-issue, queued
```

Do not queue a child until the children it is blocked by are done. A Blocked child is retried with `guild ticket retry <id>` (same id, same Issue). If it failed for a planning reason, fix the Ticket first (correct the plan, not the Worker). If a Blocked Attempt left good code, the Chief copies it in and fixes it rather than retrying, because a retry deletes the copy.

## 8. When a Ticket comes back too big

Signs: the Runner says `this Ticket is too big and will be split`; an Attempt hit the turn limit (`hard stop`) without finishing; the Gate or the Reviewer still finds work on the last Attempt (`no Attempt left`). Never just retry it as it is.

1. Read what happened: `guild board`, the Blocked reason in `guild today`, and the Ticket's records in `~/guild-work/state/runs/<id>/` (`attempt-<n>/worker.log`, `gate-report.md`, `review.json` for the Reviewer's must-fix list). The Worker's code stays in `~/guild-work/projects/<project>--<id>/` until a retry or close deletes it.
2. **Discuss it with the Master** before changing anything: what part was finished, what was too much, and whether to improve or split.
3. **Improve** (the scope was right, the Ticket was unclear): add the missing facts, update criteria as needed, then `guild ticket retry <id>` (which automatically carries forward the previous Reviewer's open must-fix list into Attempt 1).
4. **Split** (the scope was too big): write new children with this skill (steps 3 to 7), each within the limits in step 3; close the old one with `guild ticket close <id> --note "split into <ids>"`. Keep finished code: copy the files out of the copy first, and start the first new child from them.
5. Merge what the Ticket depends on first, then queue.

## Parent Ticket template

```markdown
---
project: <name>
kind: parent
door: two-way              # required: one-way if any child is
children:
  - <slug>.1
  - <slug>.2
---
# <slug>: <the whole bug or feature>

## Why
<the problem, from the Request or spec, in the Master's terms>

## Done means
<what is true for the whole piece when every child has landed>

## Children
| Id | What | Who | Blocked by | Touches |
|---|---|---|---|---|
| <slug>.1 | ... | worker | none | ... |
| <slug>.2 | ... | chief | <slug>.1 | ... |
```

## Child Ticket template

```markdown
---
project: <name>
who: worker                # or chief (then role/playbook/model/seam-tests may be left out)
role: <home-builder | builder | ...>
playbook: <home-ticket | feature | bug-fix | ...>
model: <model hint>
kind: build                # build | tests | docs | refactor
parent: <slug>
where: local               # or cloud
door: two-way              # one-way when it is hard to undo
red-on-base: yes
seam-tests:
  - <exact command>
touches:
  - <every file it changes or creates, the Seam test included>
---
# <slug>.<n>: <what it makes work>

## What to build
<the behaviour, end to end, from the user's side>

## Why
Part of Parent Ticket <slug> (<spec story / ADR>). <facts to read first>

## Blocked by
<ids, or none>

## Acceptance criteria
- [ ] <checkable by the Gate or the Verifier, at most 5>

## Seams
- `<test file>`, through <the CLI / Adapter as a process>: <input> gives <exact output>; <negative case> gives <exact output>. Catches <the real failure>.

## How to verify
`./setup`, then `./verify`; lint one file: `npx eslint <file>`.

## Follow the pattern in
`<existing file>` (<what to copy from it>), or `none: <reason>`

## Out of scope
<what not to touch>. List anything else under FOUND.
```

Unlike Matt Pocock's `to-tickets` (the upstream this follows), these Tickets **do** name file paths: `touches:` is what the checks and the Runner read.
