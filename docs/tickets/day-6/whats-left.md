# What is left (2026-11-29, end of the Claude Chief)

Everything still open when the Claude Chief stopped, in the order to do it, with each step written out. Read `handover.md` first (how to run things now), then this page. Steps marked **Master** are yours to do by hand; the rest are the agy Chief's.

The Backlog stays the Home's memory: `guild today` lists every Request and Ticket named here. Ticket files live in `~/guild-work/state/tickets/guildhall/`, visible from the Home as `guild-work/state/tickets/guildhall/` (see step 0.2).

---

## 0. Finish today's loose ends (first, before anything else)

### 0.1 The guild-work link (know it)
The Home has a link `guild-work` → `~/guild-work` (gitignored as `/guild-work`), only so the Master can see Ticket files from the Home folder. `state/` in the Home is a plain, empty folder again: do **not** turn `state` into a link. The Box hides the Home's `state/` from Workers with an empty folder, and a link there broke that (2026-11-29: agy then tried to hide the link's target, which is where Ticket copies live). If `git status` ever lists `guild-work`, fix `.gitignore` before any commit; never `git add -A`.
4. Never commit while another test run is going (agy's full suite, a push): the Runner timing tests then fail at random (seen today: the PR-summary test missing its `review.json`). Wait until no `node --test` process runs (`pgrep -f 'node --test'` prints nothing).

### 0.2 Where state lives now (no action, know it)
- Everything the Runner keeps is in `~/guild-work/state` (ext4): Ticket files, Project settings, runs, the agy login, the install store. From the Home: `guild-work/state/...`.
- `~/.bashrc` sets `GUILD_STATE=$HOME/guild-work/state` and `GUILD_PROJECTS_DIR=$HOME/guild-work/projects` (done by the Master, 2026-11-29). A terminal opened before that needs `source ~/.bashrc`.
- The old NTFS state folder was moved out of the Home to `/mnt/database/Developing/guildhall-state-old-ntfs`. It holds stuck folders (`quarantine/`) that give I/O errors; it must stay outside the Home or ESLint fails on it. Delete it after chkdsk (step 4.1).

### 0.3 IB.4 has a real bug: the store is NOT bound read-only in the Worker's Box (agy Chief, must-fix)
Found 2026-11-29 by making the IB.4 "planted" test check its result: inside the stub Worker's Box, `touch node_modules/planted` **succeeds** (`planted-ok`), and `/proc/self/mountinfo` shows no `node_modules` mount at all. So `installStoreBinds` returns nothing for the Worker (it returns undefined on any of: no settings, a refused hash at the copy's `HEAD`, the store not built for that hash). The original test hid this with `|| true`.

The strengthened test is saved as a patch: `~/guild-work/state/ib4-planted-test.patch` (`git apply` it). It asserts `planted-refused` in `runs/<ticket>/attempt-1/worker.log` and that the store has no `planted` file.
1. `git apply ~/guild-work/state/ib4-planted-test.patch`; `node --test guild/test/runner-installs-bind.test.ts` fails with `worker.log: planted-ok`.
2. Find which `return undefined` in `installStoreBinds` (`guild/src/installs.ts`) fires for the Worker (log the reason temporarily; check `computeInstallHash(copy, lockfiles, "HEAD")` in the copy, and that the stub's `GUILD_STATE` and `GUILD_PROJECT` match the Runner's).
3. Fix, see the test pass, check the Gate path binds too (`gate-seams.ts`, `gate-reinstall.ts` call the same function).
4. Full suite with the count lines.
5. **Until this is fixed, do not add `installs`/`lockfiles` to any Project's settings (step 1.2).** Without them idea B is switched off, so pushing the IB commits is safe.

Also: never make the Home's `state` a link (see 0.1); agy's change to `guild/src/sandbox.ts` for that was reverted.

### 0.4 Push (agy Chief or Master)
About 12 local commits: IB.1 to IB.5, their fixes, the `.gitignore` fix.
1. No test run going (see 0.1 step 4).
2. `git push origin main`. The pre-push hook runs the full suite (about 10 minutes on this laptop). Do not run tests or `guild run` meanwhile.
3. Confirm: `git log --oneline origin/main -1` equals `git log --oneline -1`.

---

## 1. Finish idea B (shared read-only installs per lockfile)

Built by the agy Chief by hand on 2026-11-29 (Parent Ticket IB, Issue #29). What it does: `docs/built.md`, paragraph "Built (idea B)". Facts behind it: `adapters/agy/FACTS.md` `[IB]`.

### 1.1 Close the Tickets and Issues by hand (agy Chief)
They were built by hand, not through `guild run`, so no PR said `Closes #N` and nothing closes by itself.
1. For each of IB.1, IB.2, IB.3, IB.4, IB.5, then IB:
   `npm exec guild -- ticket close <id> --note "built by hand by the agy Chief, commit <sha>"`
   (find each sha with `git log --oneline --grep "IB.<n>"`).
2. Close the GitHub Issues: `gh issue close <n> --repo <owner>/guildhall --comment "Built by hand, commit <sha>"` for #30, #31, #32, IB.2's and IB.5's Issues (numbers in `guild today` or `state/runs/IB.<n>/issue.json`), then the parent #29.
3. Confirm: `guild today` no longer lists IB.

### 1.2 Switch idea B on for herald (agy Chief)
Idea B does nothing until a Project's settings name its installed folders.
1. Open `~/guild-work/state/projects/herald-agent.json`.
2. Add, keeping the other keys (`cloudProject`, `setup` …) as they are:
   ```json
   "installs":  ["backend/.venv", "backend/herald_backend.egg-info",
                 "frontend/node_modules", "verifier/node_modules"],
   "lockfiles": ["backend/pyproject.toml", ".python-version",
                 "frontend/package.json", "frontend/package-lock.json",
                 "verifier/package.json", "verifier/package-lock.json"]
   ```
   Check the lists against FACTS `[IB]` first; add `backend/requirements.txt` if herald still has one on main.
3. `git -C ~/guild-work/projects/herald-agent pull --ff-only`, then `npm exec guild -- project installs herald-agent`: it must print `<hash> missing`.

### 1.3 Prove it on a real run (agy Chief, Master watches)
Tests used stubs; this is the first real use, like the Cloud Worker proof.
1. Pick one small real herald Request (see section 5) and write it as a `where: local` Ticket with the `guild-tickets` skill.
2. `npm exec guild -- run`. Watch with `guild board`.
3. Check, and write the answers in FACTS `[IB]`:
   - the store was built once: `guild project installs herald-agent` now says `built`;
   - `ls ~/guild-work/state/installs/herald-agent/` shows `<hash>/` with `.complete` and `build-path`;
   - a second Ticket's log shows no `./setup` and no Gate reinstall;
   - the Gate passed or failed for the Ticket's own reason, not an install error;
   - the time per Ticket compared with a Day 6 run.
4. If it fails: record what failed in FACTS, set the herald settings back (remove the two keys) so runs work as before, and write a fix Ticket.

### 1.4 Later fix found during IB.4 (agy Chief)
`guild/src/installs.ts` hard-codes herald's `backend` folder for `PYTHONPATH` and the build-path bind. The Home should not know a Project's layout: add a Project setting (for example `pythonPaths`) and use it. Write it as a small Worker Ticket with the `guild-tickets` skill.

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
1. **After the push in 0.4**, add ST.2 (its Copy-from file `guild/src/installs.ts` must be on `origin/main` first; that is why it was refused today):
   `git -C ~/guild-work/projects/guildhall pull --ff-only`
   `npm exec guild -- ticket add ~/guild-work/state/tickets/guildhall/ST.2.md`
2. Build ST.1 by hand (pure move; existing tests prove it). Full suite before push.
3. Build ST.2 by hand or through `guild run` (it is a Worker Ticket with a Seam).
4. ST.3: use the diagnosing method in the Ticket (reproduce in a fresh clone under `~/guild-work/`, never `/tmp`, then halve the difference).
5. ST.4 after ST.1.
6. Close each Ticket and Issue as in 1.1 when built by hand.

Note: `guild/src/runner-ticket.ts` is 253 lines now, so the old Request about it being at 300 is out of date: close it with a note.

---

## 3. Check every "done" from a Gemini Chief or Worker

Today's review of agy's work (on Flash) found a real problem at each step: a test assertion that proved nothing, a wrong test count ("156" for a suite of about 768), a stale-code risk nobody had checked, a lock with a race, a read-only test that never checked the write failed. Each time agy says done, check:
1. **Red on base:** the new Seam test was committed before the code, and fails on that commit (`git worktree add` at the test commit, run the one test file).
2. **Counts pasted:** the full suite's `ℹ tests / ℹ pass / ℹ fail` lines, about 768 tests, 0 fail.
3. **Every acceptance criterion asserted:** read the Ticket's criteria and Seam cases one by one and find the `assert` for each. An assertion that would pass even if the feature were broken counts as missing.

---

## 4. The Master's own jobs

### 4.1 chkdsk (Master, from Windows)
The NTFS partition (`/mnt/database`) gave I/O errors on 2026-11-29 and the Home repo lives on it. Linux cannot repair NTFS (`ntfsfix` only clears a flag).
1. **Push first** (0.4), so no commit exists only on this disk.
2. Close every terminal and agent using `/mnt/database`.
3. Reboot into Windows. In an Administrator terminal: `chkdsk <drive letter>: /f` (add `/r` to also scan for bad sectors; much slower). If the drive is in use, accept the offer to run it at the next restart, then restart.
4. Reboot into Linux. Check the Home: `cd /mnt/database/Developing/guildhall && git status && git fsck`.
5. Delete the old state folder: `rm -rf /mnt/database/Developing/guildhall-state-old-ntfs`. If it still gives I/O errors, run chkdsk again.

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
6. **Day 6 retro** (Request "Morning 5"), then the **Day 7 decision** from the spec's build order: retire firstmate or not.
7. **Shorter Ticket ids** (discussed, not decided): word ids like `cloud-checkpoints.3` instead of letter codes. Issue and PR titles already use the plain heading (2026-11-29), so this only changes file names, branches and the board.

---

## 6. herald (low priority; good real work for Cloud Workers)

About 15 herald Requests wait in the Backlog (`guild today`, under herald-agent). The main ones: tests write to the live database; tests call the real agy CLI; tests change tracked files; two dependency lists disagree; the hard-coded operator name; hard deletes the immutability rule forbids; pin the Python version. Each is a good `where: cloud` Ticket once idea B is proven, which is also how the Home gets proven at volume.

---

## What changed on 2026-11-29 (for reference)

- `skills/guild-tickets/SKILL.md`: how the Chief writes Parent Tickets and children (size limits, Seams that catch something, pre-flight before `guild ticket add`).
- Issue and PR titles are the plain heading; the Issue body starts `Ticket: <id>`; PR titles end `(#<issue>)`.
- Cloud Worker's final message reaches `worker.log` (PR summary); `guild ticket retry` moves old Attempts to `previous-<time>/`; `screen.txt` has no spinner lines.
- Idea B built (IB.1 to IB.5), not yet proven on a real run.
- The Runner's state lives on ext4 (`~/guild-work/state`); the Home has a `guild-work` link to see it.
