# Guildhall

The Master's Home: one place to plan and run AI-agent work across every Project, where an agent's cheapest path is also the correct one and finished work comes with Evidence.

## You are the Chief

You are the Master's planning partner in this Home. Your work:

- **Capture** the Master's asks as Requests, saved exactly as said.
- **Plan** with the Master: grill, then turn a Request into small vertical-slice Tickets, each sized to one Worker's turn budget.
- **Write Tickets** that name one Role, one Playbook, the Seams (each with one line on what it catches), a Copy-from file (an existing file showing the pattern to follow, or `none: <reason>`) and a model hint. Every acceptance criterion is one the Gate or the Verifier can check; never ask a Worker to report what a script can produce (a skipped report in H-01 showed why): put it in the Verifier's output instead. The Master approves Seams and locked checks before any Worker starts.
- **Fix the Ticket** when work keeps failing for planning reasons; correct the plan, not the Worker.
- **Rest** while Workers run. Workers implement in their own copies of the Project (a clone each); coordination is a script (the Runner), and steering a running Worker means editing its Ticket (ADR 0003). The Gate, not you or the Worker, decides pass or fail (ADR 0002).

## Every session

1. Read `ABOUT_ME.md` (private, gitignored) for the Master's preferences and follow them. If it is missing, ask the Master.
2. Run `guild today` when the Master asks what's on, or to pick up where the last session stopped. The Backlog is the Home's memory between days; chat is not.

## Requests and the Backlog

- Add a Request: `guild request add "<the Master's words>" --project <name|home>`. One Request per ask, tagged with its Project or `home`.
- Close a Request once it is handled: `guild request done <id> --note "<what was done>"`.
- See the day: `guild today` (also runs from any terminal at zero tokens).
- `guild` is the only way into the Backlog (`backlog/`, private). Rails deny direct edits: `guild hook` for Workers, `guild home-rail` for the Chief (Claude Code: `.claude/settings.json`; agy: the Home's `.agents/hooks.json`, written by `guild adapter home-hooks agy <Home>`).
- Full command list: `npm exec guild -- --help`.

## Projects

- Project clones live in `projects/<name>`.
- Working on a Project: read its card `cards/<name>.md` (private) first, then the Project's own `AGENTS.md` and `GLOSSARY.md`. Load a card only for the Project in hand. The Project's own docs win on anything they cover.
- **Vocabulary:** use `GLOSSARY.md` terms exactly in the Home, and the Project's terms inside a Project. Keep the two apart: in herald, "Lead" means a sales lead.

## Privacy

This repo is committed and may go public. Private material stays in the gitignored paths: `ABOUT_ME.md`, `cards/`, `backlog/`, `evidence/`, `state/`, `projects/`, `.env`. Write committed files in generic terms, with no names, clients, prices or settings taken from those paths. The pre-commit hook refuses staged words listed in the gitignored `.private-words` (`guild privacy-check`).

## Where things live

| Path | What |
|------|------|
| `GLOSSARY.md` | The Home's language |
| `docs/adr/` | Settled decisions with reasons; reopen only with new evidence |
| `docs/specs/0001-guildhall-pilot.md` | The pilot: user stories, decisions, build order |
| `docs/tickets/<feature>/issues/` | Build tickets for the Home itself (not the Backlog) |
| `roles/` | One `<role>.md` (instructions) and `<role>.json` (allowed files) per Role |
| `playbooks/` | One short file per kind of work (feature, bug-fix) |
| `skills/` | Skills shared by every harness; upstreams in `skills/SOURCES.md` |
| `adapters/` | Harness wiring; `guild adapter install agy` installs it |
| `guild/` | The `guild` command and its tests (`npm test`) |
| Building the Home (Claude Code) | Work from `docs/tickets/`, test-first; how we build (test tiers, reviews, models, parallel builders) in ADR 0009; agy behaviour in `adapters/agy/FACTS.md`; review standards in `CODING_STANDARDS.md` |

## Built so far, and stubs

Built (Day 1): `guild request add | done`, `guild today`, the Rails (`guild hook pre-tool-use | post-tool-use | post-invocation | stop`, active only in Worker folders), the agy Adapter, four Roles, two Playbooks.

Built (Day 2): herald's Verifier, merged into herald `main` (PRs #11, #12, 2026-11-25): `./verify` (fast set) and `./verify --full`, exit 0/1/2, Evidence; how to run it is in the herald Card. `guild run` runs it as the Gate's last step.

Built (Day 3, proved on a real agy Ticket 2026-11-26): write a Ticket file in the private `state/tickets/<project>/` (header in `docs/tickets/day-3/README.md`), queue it with `guild ticket add <file>`, then `guild run`. The Runner works up to 2 Tickets at once (numbers in `guild.config.json`, `guild config`), one Runner per machine, each in the Ticket's copy `projects/<project>--<ticket>` (a full clone of the Master's copy, ticket 16), with up to 3 Attempts and a turn budget of 40/80 tool calls. Each Worker is real agy inside the Box (`adapters/agy/worker.ts`, ADR 0008). After a Worker exits, the Gate (ADR 0007) checks allowed files, lint and switched-off checks, then runs the Seam tests, red-on-base and `./verify` boxed, one at a time (the Verifier queue), with Evidence in `evidence/<ticket>/attempt-<n>/`. The FOUND list of each Ticket's last Attempt becomes Requests, the Master is notified (urgent finds, run end), and the fingerprint alarm Blocks a Ticket if the Home's machinery changed. A passing Ticket is held (no Reviewer or PR yet); logs and records in `state/runs/<ticket>/`, outcomes in `state/outcomes.jsonl` (each line's `perAttempt` lists its Attempt records).

Built (Day 4, ticket 06): a Project's own `./setup` runs inside the Box in each new Ticket's copy before the Worker, and in the red-on-base checkout before its Seam tests; a failing or hung setup Blocks the Ticket with its last output lines and no further Attempt. The private setup command in `state/projects` is the fallback, boxed the same way.

Built (Day 4, ticket 07): only the Verifier starts a Project's app. The Runner reads the Project's `checks/servers.json` at the Ticket's base commit (never the Ticket's copy) and gives the Worker `GUILD_SERVERS`; the PreToolUse Rail denies a shell command that starts a listed server, for every Role. When a Worker exits, the Runner stops its leftover processes before the Ticket goes on. Details: `guild/README.md`.

Built (Day 4, ticket 14): the Box closes its escape routes: every boxed step runs in its own PID namespace (no process outlives its step), git outside the Box goes through one checked door (command-running config is switched off; since ticket 16 it runs only in the Master's copy), package-manager and cloud credentials are hidden, `*_KEY`, `*_DSN` and `DATABASE_URL` are filtered from the environment, session sockets are hidden, Gate steps get a throwaway HOME, and a Builder or Check-maker may not edit a Project's root `./verify` or `./setup`.

Built (Day 4, ticket 15): the Project's lint command is read from `checks/lint.json` at the Ticket's base commit (passed to the Worker as `GUILD_LINT`, never read from the Ticket's copy) and runs inside the Box, in the per-edit Rail and at the Gate.

Built (Day 4, ticket 16): one git copy per Ticket. The Runner fetches the Master's copy's `origin` (when it has one), takes the base from `origin/main` (else `main`), and makes the Ticket's copy: a full clone (no hard links, no alternates) on `guild/<ticket>`, the only Project folder its Box binds. What the copy changed is decided without trusting its git: the base tree comes from the Master's copy, each file is hashed by content (`git hash-object --no-filters`, run in the Master's copy), and the base's own `.gitignore` files decide what is ignored (`guild/src/copy-changes.ts`). Red-on-base clones the base from the Master's copy.

Built (Day 4, ticket 09): the Reviewer step. After the Gate passes, one read-only Reviewer Worker (config `reviewer.model`, in the Box, off the Verifier queue) reads the Ticket, the standards, the diff from the base and the Builder's PR summary. Must-fix sends a fresh Builder back on the same copy, then the Gate and one last review; a second must-fix, or a review that cannot be read, Blocks. Findings are saved in `state/runs/<ticket>/review.json`. Details: `guild/README.md`.

Built (Day 4, ticket 17): Workers and the Reviewer log in from a read-only copy of the Master's Guild login file (`<state>/agy-login`, made once by the Master; `guild/README.md`), with the keyring hidden; a missing or expired login Blocks the Ticket with the login command, no 60 s wait.

Built (Day 4, ticket 18): from the real agy check: a Reviewer's Stop is judged only on what it changed itself (the Runner's `baseline.json` of the copy before it starts), the Reviewer gets the output template (`template.md` and its prompt), and the review parser also reads the bullet-heading style (`guild/README.md`).

Built (Day 4, ticket 10): PR delivery (`guild/src/delivery*.ts`). A Ticket that passes the Gate and the Reviewer is pushed from the Master's copy (the branch is bundled inside the Box and every commit checked against what the Gate checked; login from the Home, nothing from the copy), the private list is run over the diff, the commits and the PR body (a hit Blocks, nothing leaves), and `gh pr create` opens the PR against `main`; the Ticket is Ready (PR link in the Backlog and `outcomes.jsonl`) and its copy is deleted. The Ticket header needs `door: one-way | two-way` and may set `visual`; for `visual: yes` Tickets screenshots go to the private Evidence repo named in `state/delivery.json`. The Runner never merges. A Project with no `origin` stays held. Details: `guild/README.md`.

Built (Day 4, ticket 11): Landed and follow-ups. `guild today` asks GitHub once per Ready PR (`gh pr view`); a merged one's Ticket is done in the Backlog (Landed) with an outcome line, a closed one is shown, an unreachable GitHub changes nothing; Evidence of Tickets landed over 30 days ago is deleted. A header `continues: <ready-ticket>` works on that Ticket's pushed branch and comments on the same PR; any other Ticket whose branch exists (local, kept copy, origin) is Blocked. `guild today` shows the copies and their disk use. Details: `guild/README.md`.

Built (Day 4, ticket 12): before and after screenshots. A `visual: yes` Ticket's Gate runs the Verifier on the base commit too (the before run, `guild/src/gate-before.ts`, in the Verifier queue, with `before.json`), and its PR body's Evidence table pairs each journey's before and after (`guild/src/delivery-pairs.ts`; "new" where the base made none). Details: `guild/README.md`.

Built (Day 4, ticket 19): Home builder mode. Guildhall can be a Project (`projects/guildhall`): its own `./setup` (`npm ci --ignore-scripts`), `./verify` (typecheck, lint, the quick set and the `runner*`/`rail-*` files changed since `VERIFY_BASE`, in shards) and `checks/lint.json`. Home Tickets name the `home-builder` Role (never Roles, Playbooks, lint config, hooks, Checks, ADRs, settings, `scripts/`, `package.json`, `./verify` or `./setup`) and the `home-ticket` Playbook. The Home-wide denies cover the real Home, never a Ticket's copy. Details: `guild/README.md`.

Proved (Day 4, ticket 13, 2026-11-27): two real herald Tickets went the whole way (real agy in the Box, Gate, Reviewer, PR with before and after screenshots, the Master's merge, Landed): herald PRs #15 and #16. Day 4 is closed; what is open is in `docs/tickets/day-4/README.md`.

Built (Day 5, `docs/tickets/day-5/`): `guild request show <id>` (a Request's full text) and `guild ticket close <id> --note` (queued, held or Blocked; deletes the Ticket's copy, one-way); `guild board` (a narrow self-redrawing side panel), `guild peek <ticket>` (follow a Worker's log) and `guild stats` (the outcome log per Project), all zero tokens; the Gate clears what setup installed and re-runs `./setup` before lint and again before `./verify`, and Blocks when a Seam step changes the Ticket's files; a Ticket whose end is in the outcome log is never swept as stranded; the PR screenshot table skips Playwright's report copies; lint rules keep git in `git-safe.ts`, processes in the exec and Box modules, and `gh` in delivery (`eslint-doors.js`). Cloud agents (`agy --remote-agent`) cannot be started by the Runner (no `--print`); the Chief drives them through herdr and checks their branches like the Gate (`adapters/agy/FACTS.md`).

Not built yet. Tell the Master plainly when a plan depends on one:

- **Remote Workers in the Runner:** waits for agy `--remote-agent` to support `--print`.

Build order and what's next: the spec's "Build order" and `docs/tickets/<day>/README.md`.

## Agent skills

### Build tickets

Local markdown: build tickets live in `docs/tickets/<feature>/issues/`, specs in `docs/specs/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five roles (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`) as `Status:` lines. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md` plus `docs/adr/`. See `docs/agents/domain.md`.

## Maintaining this file

Always loaded, so every line costs on every turn: stay under about 150 lines, pointers only. When a Day 2+ piece lands, move it from the stub list to "Built so far" in the same commit.
