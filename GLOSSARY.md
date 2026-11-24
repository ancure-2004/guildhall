# Guildhall

One place to work on every project with AI coding agents, built so the cheapest path for an agent is also the correct one, and finished work comes with proof.

## Places

**Home**:
The single repo you open every day; it holds the shared instructions, skills, rails, backlog, and the clones of every project.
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

**Worker**:
An agent that takes exactly one Ticket, works in its own worktree without supervision, and finishes Ready or Blocked.
_Avoid_: crewmate, subagent, ship

**Role**:
A named kind of Worker (such as Builder or Check-maker) with its own short instructions and its own allowed files, enforced by Rails; each Ticket names one Role.
_Avoid_: persona, profile, specialist

**Runner**:
The script that starts Workers on Tickets, enforces concurrency, and records each outcome; it is not an agent.
_Avoid_: supervisor, watcher, orchestrator

**Adapter**:
The harness-specific wiring (hook registration, skill install paths) that lets one harness run the Home.
_Avoid_: plugin, integration

## Work

**Backlog**:
The Home's single list of Requests and Tickets, each tagged with its Project (or the Home itself); it is private to the Home and is how the Home remembers between days.
_Avoid_: task list, queue, todo

**Request**:
The Master's rough ask, saved as said ("clean the herald codebase"); the Chief turns it into Tickets when planning with the Master.
_Avoid_: task, idea, todo

**Ticket**:
One small vertical slice of work with acceptance criteria, sized to fit inside one Worker's turn budget.
_Avoid_: task, issue, job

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
A Ready Ticket whose PR the Master has merged.
_Avoid_: shipped, done

**Blocked**:
A Ticket whose Worker could not get passing Evidence within its attempts or budget; it keeps its worktree, failing Evidence, and a diagnosis.
_Avoid_: failed, stuck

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
The check that runs when a Worker says it is done: it runs the Verifier and the Seam tests itself and refuses completion unless both pass.
_Avoid_: review, approval

**Seam**:
A real front door in a Project's code (an API endpoint, a module's public function) where behaviour is tested without looking inside; each Ticket names its Seams.
_Avoid_: unit, test point

**Check**:
A lint rule, type, or test in a Project that makes a known mistake impossible to land; every correction becomes a Check where one is possible.
_Avoid_: rule (when meaning written prose), guideline

**Rail**:
A restriction enforced by a hook or script rather than by written instructions.
_Avoid_: rule, guideline
