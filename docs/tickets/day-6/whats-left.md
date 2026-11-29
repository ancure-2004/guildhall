# What is left (2026-11-29, end of the Claude Chief)

Everything still open when the Claude Chief stopped, in the order to do it, with each step written out. Read `handover.md` first (how to run things now), then this page. Steps marked **Master** are yours to do by hand; the rest are the agy Chief's.

The Backlog stays the Home's memory: `guild today` lists every Request and Ticket named here. Ticket files live in `~/guild-work/state/tickets/guildhall/`, visible from the Home as `guild-work/state/tickets/guildhall/` (see step 0.2).

---

## 0. Where things stand (end of 2026-11-29)

- **Idea B is built, switched on for herald and proven on a real run** (H-23 to herald PR #32). Its Tickets and Issues (IB, IB.1 to IB.5, #29 to #34) are closed.
- **Bug found and fixed on the way:** the Worker's Adapter used to look for the install settings in the Worker's private state folder, found none and bound nothing, so a Worker could write into the shared `node_modules`. Now the Runner computes the binds once and passes them as `GUILD_INSTALL_BINDS` (5693f1e); the IB.4 test asserts the write is refused.
- **Where state lives:** everything the Runner keeps is in `~/guild-work/state` (ext4): Ticket files, Project settings, runs, the agy login, the install store. `~/.bashrc` sets `GUILD_STATE` and `GUILD_PROJECTS_DIR`; a terminal opened before that needs `source ~/.bashrc`. From the Home you see it through the link `guild-work/` (gitignored).
- **Never make the Home's `state` a link.** The Box hides the Home's `state/` from Workers with an empty folder; a link there broke that on 2026-11-29. `state/` in the Home is a plain, empty folder.
- **The old NTFS state** is at `/mnt/database/Developing/guildhall-state-old-ntfs` (outside the Home, or ESLint fails on its broken folders). chkdsk has run (4.1): delete it.
- **Never commit while another test run is going** (agy's full suite, a push): the Runner timing tests then fail at random. Wait until `pgrep -f '^node .*--test'` prints nothing. Never `git add -A` in the Home.

---

## 1. Idea B: proven on a real run (2026-11-29)

What idea B does: `docs/built.md`, paragraph "Built (idea B)". Facts behind it: `adapters/agy/FACTS.md` `[IB]`.

### 1.1 The proof (done)
The Master ran two herald Tickets through `guild run` (H-23, H-24, `where: local`):
- **The store was built once** (herald: 848 MB) and reused; no Worker ran `./setup`.
- **First try:** both Blocked in 90 seconds, for two reasons: the Tickets said `model: flash` (agy knows no such model, so each Worker died at once), and an IB.4 bug hid the venv at its build path (every Seam test exit 127). Both fixed (d49ca41, with `guild/test/runner-installs-venv.test.ts`); a Request asks `guild ticket add` to refuse unknown models.
- **Second try:** H-23 passed Gate and Reviewer in one Attempt (62 turns, about 8 minutes) and opened herald PR #32. H-24 passed the Gate but the Reviewer asked for changes on its last Attempt (section 1.5).

Settings in use, `~/guild-work/state/projects/herald-agent.json`:
```json
{
  "cloudProject": "herald-agent",
  "installs": ["backend/.venv", "backend/herald_backend.egg-info", "frontend/node_modules", "verifier/node_modules"],
  "lockfiles": ["setup", "backend/pyproject.toml", ".python-version", "frontend/package.json", "frontend/package-lock.json", "verifier/package.json", "verifier/package-lock.json"]
}
```
`setup` is in `lockfiles` on purpose: a change to the setup script changes the installs. If herald adds a dependency file, add it here. `guild project installs herald-agent` prints `<hash> built` or `missing`.

### 1.2 Still to do
1. Merge herald PR #32 (H-23) after reading it; `guild today` then marks it Landed.
2. H-24: section 1.5.
3. After merges: `guild project installs herald-agent --prune`.

### 1.3 If the real run goes wrong
1. **Switch idea B off for herald:** edit `~/guild-work/state/projects/herald-agent.json` back to `{"cloudProject": "herald-agent"}` (keep `cloudProject`; remove only `installs` and `lockfiles`). Herald runs then work exactly as before idea B.
2. **Retry the Ticket** if it was Blocked by the store, not by its own work: `npm exec guild -- ticket retry <id>` (same id, same Issue).
3. **Keep the evidence:** do not delete `~/guild-work/state/installs/herald-agent/` or the run folder yet. Note in FACTS `[IB]` what failed, with the exact error line from `state/runs/<ticket>/attempt-<n>/` and the step in 1.2 where it showed.
4. **Common causes to check first:**
   - a half-built store (`<hash>.building` or `<hash>.lock` left after a killed run): stop all runs, delete those two, run again;
   - a tool writing inside `node_modules` or `.venv` (it fails with "Read-only file system"): FACTS `[IB]` lists the known writers; point that tool's cache at the step's own folder;
   - Python importing old code: `python -c 'import app; print(app.__file__)'` in the Box must print the Ticket's copy, not `build-<hash>`;
   - the venv's own scripts failing ("No such file"): the store must also be bound at its `build-path`.
5. **Write a fix Ticket** with `skills/guild-tickets`, and switch idea B back on only after it lands.

### 1.4 Later fix found during IB.4 (agy Chief)
`guild/src/installs.ts` hard-codes herald's `backend` folder for `PYTHONPATH` and the build-path bind. The Home should not know a Project's layout: add a Project setting (for example `pythonPaths`) and use it. A small Worker Ticket with `skills/guild-tickets`.

### 1.5 When the Reviewer asks for changes on the last Attempt (H-24, 2026-11-29)
The Gate passed but the Reviewer's must-fix list came on Attempt 3 of 3, so the Ticket is Blocked with `the Reviewer asks for changes and no Attempt left to make them`.

**Where the Reviewer's list is kept:**
- `~/guild-work/state/runs/<ticket>/review.json`: every round's `mustFix` list, the attempt it came on, and the PR summary;
- `~/guild-work/state/runs/<ticket>/review-<n>/`: what the Reviewer saw (`diff.patch`) and said (`worker.log`);
- `~/guild-work/state/outcomes.jsonl`: the Blocked line with the list in `reason`;
- `guild board` and `guild today`: the Blocked line, cut short;
- the Worker's work: still in its copy, `~/guild-work/projects/<project>--<ticket>/` (its commits), until `guild ticket retry` or `guild ticket close` deletes it.
It is **not** written to the GitHub Issue.

**What to do (the Chief, with the Master; the general rule for any Ticket that comes back too big is step 8 of `skills/guild-tickets/SKILL.md`):**
1. Read the list: `python3 -c "import json;[print('-',m) for m in json.load(open('$HOME/guild-work/state/runs/<ticket>/review.json'))['rounds'][-1]['mustFix']]"`.
2. Decide per item: a real problem, or one the Ticket caused (an item outside the Ticket, like H-24's `.ruff_cache` files, which H-23's change ignores once merged).
3. **Fix the Ticket, not the Worker:** add each real item to the Ticket as an acceptance criterion or a "do not" line (H-24: "do not silence the warning with `warnings.filterwarnings`"; "keep one definition, import it, never copy it"). A retry starts from a fresh copy at `origin/main` and does not get the old must-fix list, so the Ticket must carry it.
4. Merge anything it depends on first (H-24 after H-23).
5. `guild ticket retry <ticket>`, then `guild run`. Same id, same Issue, 3 new Attempts.
6. If the code in the copy is nearly right and the items are small, the Chief may instead copy the files out of the copy before retrying (retry deletes it) and ask for a small Ticket that starts from them.

Request saved for the Home: a retry should carry the last must-fix list into Attempt 1, and the list should be posted on the Issue.

---

## 2. Make the Home sturdier (Parent Ticket ST, Issue #35)

Files: `~/guild-work/state/tickets/guildhall/ST*.md`. About 4 to 6 hours of agy work in all. The Master approved the breakdown and Seams on 2026-11-29.

| Order | Ticket | Issue | Who | What |
|---|---|---|---|---|
| 1 | ST.1 | #36 | Chief | Split `adapters/agy/cloud-worker.ts` (exactly 300 lines) by reason; no behaviour change |
| 2 | ST.2 | not added yet | Worker | `guild ticket add` judges Tickets at `origin/main`, not the Master's working tree |
| 3 | ST.3 | #37 | Chief | Find why Runner tests pass only in the main checkout; fix or fail clearly |
| 4 | ST.4 | #38 | Chief | Shrink the lint door allowed-lists, one door per commit |

Steps:
1. Add ST.2 (it needed the IB push first, done 2026-11-29) (its Copy-from file `guild/src/installs.ts` must be on `origin/main` first; that is why it was refused today):
   `git -C ~/guild-work/projects/guildhall pull --ff-only`
   `npm exec guild -- ticket add ~/guild-work/state/tickets/guildhall/ST.2.md`
2. Build ST.1 by hand (pure move; existing tests prove it). Full suite before push.
3. Build ST.2 by hand or through `guild run` (it is a Worker Ticket with a Seam).
4. ST.3: use the diagnosing method in the Ticket (reproduce in a fresh clone under `~/guild-work/`, never `/tmp`, then halve the difference).
5. ST.4 after ST.1.
6. Close each Ticket built by hand: `npm exec guild -- ticket close <id> --note "built by hand, commits <sha>"`, then `gh issue close <n> --comment "..."`. If the Backlog already says done, just close its Issue.

Note: `guild/src/runner-ticket.ts` is 253 lines now, so the old Request about it being at 300 is out of date: close it with a note.

---

## 3. Check every "done" from a Gemini Chief or Worker

Today's review of agy's work (on Flash) found a real problem at each step, the last one a Worker able to write into the shared install: a test assertion that proved nothing, a wrong test count ("156" for a suite of about 768), a stale-code risk nobody had checked, a lock with a race, a read-only test that never checked the write failed. Each time agy says done, check:
1. **Red on base:** the new Seam test was committed before the code, and fails on that commit (`git worktree add` at the test commit, run the one test file).
2. **Counts pasted:** the full suite's `ℹ tests / ℹ pass / ℹ fail` lines, about 768 tests, 0 fail.
3. **Every acceptance criterion asserted:** read the Ticket's criteria and Seam cases one by one and find the `assert` for each. An assertion that would pass even if the feature were broken counts as missing.

---

## 4. The Master's own jobs

### 4.1 chkdsk: done 2026-11-29 evening (what happened, and what to watch)
The Master ran chkdsk on the NTFS partition (`/mnt/database`) from Windows and turned Windows Fast Startup off (`powercfg /h off`; with it on, Windows leaves NTFS half-open and Linux writes then damage it).
- **chkdsk emptied 8 tracked files in the Home** (0 bytes, among them `guild/src/ticket-retry.ts`, which made `guild` skip the `run` and `ticket` commands). `git fsck` was clean, so all were restored from git with `git checkout -- <files>`; their tests and the typecheck passed after.
- **After any chkdsk or I/O error, check the Home before working:** `git status --short` (any `M` you did not make, or a diff of only deleted lines, means a damaged file: restore it from git) and `guild --help` (no `skipped` lines).
- **Private files cannot come back from git.** Back them up after changes: `~/guild-backup/<date>/` holds `ABOUT_ME.md`, `.private-words`, `cards/`, the Backlog and `state/` (last copy 2026-11-29 02:30).
- chkdsk left recovered fragments in `/mnt/database/found.000`; safe to delete.
- If files go empty again, move the Home to the Linux disk (`mv /mnt/database/Developing/guildhall ~/guildhall`, then update the `guild` alias, agy's default project path and this page).

### 4.2 Cleanup (Master or agy Chief; Request "Morning 3")
1. `guild today` shows "Ticket copies: N". Remove copies of Tickets that are done or closed (each under `~/guild-work/state/runs/<ticket>/` or the copies folder `guild today` names).
2. Old install stores: `npm exec guild -- project installs herald-agent --prune`.
3. Close the Request with `guild request done <id> --note "..."`.

### 4.3 Approve Seams
Every new Parent Ticket's Seams and locked checks need the Master's OK before a Worker starts (AGENTS.md). The agy Chief shows the breakdown table from the `guild-tickets` skill (step 6); answer before it runs `guild ticket add`.

---

## 5. Next pieces of work (grill first, then Parent Tickets with `skills/guild-tickets`)

Each is a Request in the Backlog. Grill with the agy Chief, save a spec with `to-spec` if it is big, then write Tickets with the skill.

1. **GitHub Actions for the full suite** (Request "Morning 4"). The suite takes about 10 minutes on the laptop; CI runs it on GitHub's machines and could later let Workers build Runner Tickets (the Box cannot start inside a Box locally). Estimate the time per run first.
2. **Close the parent Issue automatically** when its last child lands (today the Chief closes it by hand). Not a Request yet: add it with `guild request add`. Natural home: the Landed check (`guild/src/landed.ts`).
3. **Playbook gaps** (Request rq-for-both-local-and-cloud-workers-the-fea-1a): `feature` and `bug-fix` Playbooks say "run typecheck and single test files as you go", and every Playbook names the tdd skill. Small; Playbooks are the Chief's files.
4. **Reviewer Playbook and Playbooks in each Project** (Request rq-the-reviewer-step-create-a-reviewer-play-09). Recommendation from the Claude Chief, to grill: the Reviewer sends back only must-fix kinds (a bug this change adds, a security hole, an unmet criterion or Seam, a broken `CODING_STANDARDS.md` rule); everything else goes in the PR body or a FOUND Request; one fix round only, and the second review checks only the must-fix list. Playbooks copied by a `guild` command into each Project (for example `.guild/playbooks/`), denied by the Role and refused by the Gate if changed. Soft engineering advice as linked documents, not pasted into every prompt, to save quota.
5. **Cloud Worker Attempt 2 in the same chat** (Request rq-attempt-2-for-a-cloud-worker-in-the-same-61).
6. **Day 6 retro** (Request "Morning 5"), the Day 7 decision is made: firstmate was retired and deleted on 2026-11-29 (its projects moved to `/mnt/database/Developing/projects`; the Home's `projects/herald-agent` link points there).
7. **Shorter Ticket ids** (discussed, not decided): word ids like `cloud-checkpoints.3` instead of letter codes. Issue and PR titles already use the plain heading (2026-11-29), so this only changes file names, branches and the board.

---

## 6. herald (low priority; good real work for Cloud Workers)

About 15 herald Requests wait in the Backlog (`guild today`, under herald-agent). The main ones: tests write to the live database; tests call the real agy CLI; tests change tracked files; two dependency lists disagree; the hard-coded operator name; hard deletes the immutability rule forbids; pin the Python version. Each is a good `where: cloud` Ticket once idea B is proven, which is also how the Home gets proven at volume.

---

## What changed on 2026-11-29 (for reference)

- `skills/guild-tickets/SKILL.md`: how the Chief writes Parent Tickets and children (size limits, Seams that catch something, pre-flight before `guild ticket add`).
- Issue and PR titles are the plain heading; the Issue body starts `Ticket: <id>`; PR titles end `(#<issue>)`.
- Cloud Worker's final message reaches `worker.log` (PR summary); `guild ticket retry` moves old Attempts to `previous-<time>/`; `screen.txt` has no spinner lines.
- Idea B built (IB.1 to IB.5), reviewed, pushed, switched on for herald and proven on a real run (H-23 to PR; section 1).
- The Runner's state lives on ext4 (`~/guild-work/state`); the Home has a `guild-work` link to see it.
