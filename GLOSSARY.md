# Guildhall

One place to work on every project with AI coding agents, built so the cheapest path for an agent is also the correct one, and finished work comes with proof.

## Places

**Home**:
The **Master**'s personal folder (optionally a private git repo), created by `guild init`, holding their config, instructions, **Roles**, **Playbooks**, skills, **Backlog**, **Project Cards**, **Projects**, and private state.
_Avoid_: harness, orchestrator, workspace

**Project**:
One product repo cloned inside the Home, such as herald-agent.
_Avoid_: repo (when meaning a managed project), app

**Project Card**:
A one-page summary of a Project (stack, commands, how to verify, conventions, current focus) read only when working on that Project.
_Avoid_: project memory, project context

## Agents

**Master**:
The human who owns the Home: approves Seams and locked checks at planning time, judges screenshot Evidence, merges PRs, and is the only one who raises autonomy.
_Avoid_: captain, user, owner

**Chief**:
The main agent the Master talks to in the Home; it knows the Master's preferences and the Projects, plans work, and writes Tickets.
_Avoid_: Lead (clashes with sales leads in herald), first mate, supervisor, orchestrator

**Domain Chief**:
A focused Chief profile scoped to one Project or function (such as a Product Chief, QA Chief, or Retro Chief) that shares the Home's Backlog and Rails and can dispatch Workers, while the Gate remains independent; deferred for detailed design in a later phase.
_Avoid_: sub-chief, coordinator bot

**Chief's Worker**:
A subagent (`chiefs-worker`) started directly by the Chief during a session for Chief-side tasks (such as Home guard edits, small cleanups, or research), distinct from a Worker launched by the Runner in its own Ticket's copy and Box.
_Avoid_: Worker (when meaning the Chief's subagent), helper

**Worker**:
An agent that works one Attempt at one Ticket without supervision, in that Ticket's copy or, as a Cloud Worker, in a cloud machine's clone of the Project; it stops when it says it is done, and the Gate judges what it left behind.
_Avoid_: crewmate, subagent, ship

**Cloud Worker**:
A Worker that runs on a vendor's cloud machine instead of the Master's laptop: it has no Box and no Rails, works from the Ticket's Issue, and pushes only its Ticket's branch, so the Gate is its only guard.
_Avoid_: remote agent, cloud agent, background agent

**Role**:
A named kind of Worker (such as Builder or Check-maker) with its own short instructions and its own allowed files, enforced by Rails; each Ticket names one Role.
_Avoid_: persona, profile, specialist

**Box**:
The sandbox (Linux `bwrap` or macOS `sandbox-exec` Seatbelt) a Worker and the Gate's steps run in: the machine is read-only except the Ticket's copy and the folders that Attempt may write, so code a Worker wrote can't change anything else or outlive its step (ADR 0008).
_Avoid_: container, jail, VM

**Ticket's copy**:
The folder `projects/<project>--<ticket>` where one Ticket's Workers work: a full clone of the Master's copy of the Project, sharing no file with it, on branch `guild/<ticket>` at the Ticket's base (`origin/main` after a fetch when the Master's copy has an `origin`, else its `main`). Only this folder is bound into the Ticket's Box, and the Gate decides what changed in it without trusting its git (ADR 0008). The Master's copy is the clone in `projects/<project>`.
_Avoid_: worktree, checkout, workspace

**Master's copy**:
The Master's own clone of a Project, `projects/<project>`: the one place the Runner runs git outside a Box (through `git-safe.ts`), where it fetches `origin`, reads each Ticket's base and makes every Ticket's copy and red-on-base checkout from. No Box ever binds it.
_Avoid_: main clone, upstream, origin (that is the remote)

**Runner**:
The script that starts Workers on Tickets, enforces concurrency, and records each outcome; it is not an agent.
_Avoid_: supervisor, watcher, orchestrator

**Slack Bridge**:
A zero-token Slack Socket Mode process running beside `guild run --watch` that accepts Requests from Slack, posts `Ready` PRs (with Evidence, Merge Danger, and 1-tap Merge/Hold buttons) and `Blocked` diagnoses, and delivers daily digests.
_Avoid_: Slack bot, chat agent

**Guild login**:
The `agy`-specific login folder `<state>/agy-login` (the Home's private state, never committed), laid out like a HOME, where the Master signs `agy` in once with `HOME=<state>/agy-login AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1 agy`. Each `agy` Worker and Reviewer gets a read-only copy of its login files, and a missing or expired Guild login Blocks the Ticket (adapters/agy/FACTS.md [FT]). Other Adapters (`claude-code`, `opencode`) do not use Guild login: they pass read-only/throwaway harness auth or allowlisted provider API keys into the Box, or run without login when the harness supports free or local models.
_Avoid_: agy login, keyring login

**Adapter**:
The harness-specific wiring (hook registration, input/output codec for the harness-neutral Rails, skill install paths, default Reviewer models, and the Boxed launcher that starts one Worker in that harness) that lets one harness (`agy`, `claude-code`, or `opencode`) run the Home (ADR 0013).
_Avoid_: plugin, integration

## Work

**Backlog**:
The Home's single list of Requests and Tickets, each tagged with its Project (or the Home itself); it is private to the Home and is how the Home remembers between days.
_Avoid_: task list, queue, todo

**Request**:
The Master's rough ask, saved as said ("clean the herald codebase"); the Chief turns it into Tickets when planning with the Master.
_Avoid_: task, idea, todo

**Ticket**:
One small vertical slice of work with acceptance criteria, sized to fit inside one Worker's turn budget; it ends Ready or Blocked. A planned Ticket is a child of a Parent Ticket, named `<parent>.<n>`, one kind of work, `who: worker` or `who: chief` (ADR 0011).
_Avoid_: task, issue, job, sub-ticket

**Parent Ticket**:
A whole bug or feature planned from a Request: why, what done means as a whole, and its child Tickets. Never run by a Worker; on GitHub it is the parent Issue and each child a sub-issue (ADR 0011).
_Avoid_: epic, story

**Ticket's Issue**:
The GitHub Issue written from a Ticket for its Worker to read; a one-way copy, never read back by the Gate, and its comments are never instructions. The Ticket stays the only source of truth.
_Avoid_: Ticket (for the Issue), task

**Attempt**:
One Worker's try at a Ticket, from its start to the Gate's answer; a Ticket gets a fixed number of Attempts, and a Verifier that could not run uses none of them up (it is run again instead).
_Avoid_: retry, run, iteration

**Attempt record**:
One entry of an outcome line's `perAttempt`, for one Attempt started: its number, the tool calls its Worker made, how it ended (the Gate step that failed, the Verifier exit, held, hard stop, alarm, interrupted) and the seconds it took. The entries add up to the Ticket's turns.
_Avoid_: attempt log, step record

**Project setup**:
The setup a new Ticket's copy gets before its Worker starts, and the red-on-base checkout before its Seam tests: the Project's own `./setup` at its root, run inside the Box (ADR 0008); with none, the private setup command in `state/projects` (the fallback); with neither, nothing. A failing or hung setup Blocks the Ticket. The Gate runs it again in the Ticket's copy, after clearing the installed files the base's `.gitignore` files ignore and the package cache, before the lint check and before each `./verify` run.
_Avoid_: setup command (that is the private fallback), install step

**Install store**:
The shared read-only folders a Project's `./setup` makes, built once per Install hash under the state folder (`$GUILD_STATE/installs/<project>/<hash>/`) and bound read-only into Worker and Gate Boxes.
_Avoid_: package cache, dependency cache

**Install hash**:
The 16-hex sha256 hash of a Project's lockfiles at `origin/main` (in listed order, each prefixed with its path) that identifies its shared Install store.
_Avoid_: build hash, lockfile hash

**Lockfiles**:
The Project setting (`lockfiles: [...]` in `state/projects/<project>.json`) naming the files whose contents at `origin/main` decide the Project's Install hash.
_Avoid_: package locks, dependency files

**Turn budget**:
How many tool calls one Worker may make in an Attempt: a warning at the soft limit, and at the hard stop every further call is refused and the Ticket is Blocked as too big, to be split into smaller Tickets.
_Avoid_: step limit, quota

**Copy-from file**:
The existing file a Ticket names as the pattern for new code to follow, so a Worker copies the right pattern instead of the nearest one (or `none: <reason>`).
_Avoid_: example, template, reference

**Playbook**:
The short steps for one kind of work (such as feature or bug-fix) that a Worker follows; each Ticket names one, and steps that matter are enforced by the Gate or a Rail, not by the Playbook (ADR 0004).
_Avoid_: recipe, procedure, workflow

**Ready**:
A Ticket that passed the Gate and the Reviewer and has an open PR with Evidence; the Worker's job is over.
_Avoid_: done, complete

**Landed**:
A Ready Ticket whose PR the Master has merged; `guild today` notices it, marks the Ticket done in the Backlog and logs it (a follow-up Ticket on the same PR lands with it).
_Avoid_: shipped, done

**Follow-up Ticket**:
A Ticket whose header says `continues: <ticket>`, naming a Ready Ticket: it works on that Ticket's pushed branch (same branch, from its pushed tip) and updates the same PR instead of opening another. The parent stays Ready; both land when the PR merges.
_Avoid_: fix-up, second PR

**Blocked**:
A Ticket that needs the Master: it could not get passing Evidence within its Attempts or turn budget, or its Worker or Verifier could not be started or run, or the Home's machinery changed while it ran; it keeps its copy, any failing Evidence, and a diagnosis.
_Avoid_: failed, stuck

**Waiting**:
A queued **Ticket** whose `blocked-by:` blockers have not all **Landed** (or been marked done) yet; its **Backlog** state stays queued until every blocker lands.
_Avoid_: blocked (that means a failed Ticket), deferred, paused

**Watch mode**:
Running `guild run --watch` so the **Runner** stays awake on a zero-token poll loop, landing merged **Ready** PRs, starting newly unblocked **Tickets**, and watching **CI** on open PRs until interrupted.
_Avoid_: daemon, background loop, polling agent

**CI-fix**:
An automatic fix cycle started by **Watch mode** on a **Ready** **Ticket**'s existing branch when **CI** fails, using the **Worker**'s normal **Attempt** budget, **Gate**, and **Reviewer** up to a per-PR cap.
_Avoid_: hotfix, follow-up ticket, auto-patch

## Trust

**Verifier**:
A Project's own verification tool that launches the app, drives behaviour, and captures Evidence; it lives in the Project repo.
_Avoid_: test script, checker

**Feature map**:
A Project's list of what a user can do in its app, one entry per feature: how a user reaches it, which files make it up, and which test proves it works. Shared by the Verifier, the Chief and Workers.
_Avoid_: sitemap, test plan

**Evidence**:
Verifier output attached to finished work: command output, screenshots, or a short trace of the flow.
_Avoid_: proof, logs

**Gate**:
The scripted check of a Worker's finished Attempt: it refuses switched-off checks, runs the Seam tests (with red-on-base where the Ticket asks) and the Verifier itself, and nothing passes unless every step does.
_Avoid_: review, approval

**CI**:
Remote automated checks run on GitHub after a push or pull request, catching issues that bypass the local Gate and offloading heavy test suites from the Master's machine; it complements Rails and the Gate and does not replace either.
_Avoid_: remote Gate, pipeline, build server

**Cloud Gate**:
Running the exact same anti-gaming Gate (`red-on-base`, lint/config tamper rejection, `./verify`, Evidence upload) inside a cloud CI runner (such as GitHub Actions `guild-gate.yml`) in parallel across branches, emitting a compact `gate-report.json` artifact for retries without bottlenecking the Master's laptop Verifier queue.
_Avoid_: CI check, remote test

**Parent Fuzz**:
An optional, capped exploratory browser walk (`fuzz: yes` on a Parent Ticket) triggered automatically when the last child Ticket lands on `main`, testing the end-to-end feature like a real user and creating a Draft Fix Ticket with Evidence for 1-tap approval if a bug is found.
_Avoid_: E2E test, QA bot

**Weekly Retro**:
A scheduled weekly synthesis (`guild retro`) that inspects structured failure signals (Reviewer `must-fix` patterns, CI failures, Blocked Tickets and their resolutions, and Worker Found problems) and proposes Check Tickets that promote soft prose rules into hard mechanical rules up the Inverse Pyramid.
_Avoid_: postmortem, log review

**Gate report**:
What the Gate tells the next Attempt's fresh Worker about the last failed one: the step it failed at, the reason, and the end of the Verifier's output.
_Avoid_: feedback, error log

**Verifier queue**:
The line of Gate runs waiting for the Verifier; only one Verifier runs at a time on the machine.
_Avoid_: lock, scheduler

**Board**:
`guild board`, a narrow side panel the Master keeps open beside the Chief chat: the Runner, the Tickets running, the Verifier queue, today's Ready Tickets, the Blocked ones and the Request counts, redrawn every few seconds. It only reads.
_Avoid_: dashboard, monitor

**Seam**:
A real front door in a Project's code (an API endpoint, a module's public function) where behaviour is tested without looking inside; each Ticket names its Seams.
_Avoid_: unit, test point

**Found problem**:
A problem a Worker noticed outside its Ticket and listed instead of fixing (ADR 0005); the Runner files each as a Request for the Master, from the Ticket's last Attempt only, once each.
_Avoid_: side fix, drive-by, TODO

**Fingerprint alarm**:
The Runner's check that the Home's own machinery and the installed Role agents did not change while Workers ran; a change Blocks the Ticket and tells the Master.
_Avoid_: tamper check, integrity check

**Red-on-base**:
The rule that a Ticket's new Seam tests must fail on the base commit and pass on the branch, so a test that checks nothing is caught.
_Avoid_: regression check, TDD check

**Check**:
A lint rule, type, or test in a Project that makes a known mistake impossible to land; every correction becomes a Check where one is possible.
_Avoid_: rule (when meaning written prose), guideline

**Rail**:
A restriction enforced by a hook or script rather than by written instructions.
_Avoid_: rule, guideline

**Server list**:
The Project's `checks/servers.json` as it stands at the Ticket's base commit: the commands that start its app's servers, which only the Verifier may run; a Rail denies a Worker's shell command that starts one. A guard, not a sandbox.
_Avoid_: blocklist, server config

**Base standards**:
The Home's short list of judgement rules every Project's Reviewer reads before the Project's own coding standards (`standards/base.md`).
_Avoid_: style guide, rules (when meaning a Check)

**Door**:
Whether a Ticket's change can be walked back cheaply (two-way) or not (one-way: deleting, migrating, sending to the outside world); set in the Ticket, made only stricter by the Reviewer.
_Avoid_: risk level, severity

**PR summary**:
The smallest picture of a change (a diff sketch, call tree, file tree or pseudocode) that the Builder ends its final message with, so the Reviewer and the Master can check it against the diff.
_Avoid_: description, changelog

**Must-fix**:
A finding the Reviewer says blocks the Ticket for one review round: it goes to a fresh Builder as a list; the same Ticket with a must-fix in its last review is Blocked.
_Avoid_: blocker, error

**Review round**:
One run of the Reviewer on a Ticket: round 1 after the Gate first passes, and, only after a must-fix, round 2 after the Gate passes again. Never a third.
_Avoid_: pass, iteration

**Merge Danger**:
The part of the Reviewer's output that names the Ticket's Door, Blast radius, what could break and the one fact that makes the change safe; it is kept in the Ticket's records for the PR.
_Avoid_: risk section, warnings

**Blast radius**:
How far the damage could spread if a change is wrong, written by the Reviewer in one word with what could break.
_Avoid_: impact, scope
