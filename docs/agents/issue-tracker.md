# Issue tracker: Local Markdown

Tickets for building Guildhall itself live as committed markdown files in `docs/tickets/`. Specs stay in `docs/specs/`.

These are build tickets for this repo only. They are not the Home's Backlog (Requests and Tickets for Projects, kept in tasks-axi under the gitignored `backlog/`).

## Conventions

- One feature per directory: `docs/tickets/<feature-slug>/`, for example `docs/tickets/day-1/`
- The spec is the file in `docs/specs/` the feature comes from (for example `docs/specs/0001-guildhall-pilot.md`); `docs/tickets/<feature-slug>/README.md` links to it and the section covered
- Implementation issues are one file per ticket at `docs/tickets/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01`, never a single combined tickets file
- Blocking edges are a `Blocked by: NN, NN` line near the top of each issue file
- Triage state is recorded as a `Status:` line near the top of each issue file (see `triage-labels.md` for the role strings); a finished ticket gets `Status: done`
- Comments and conversation history append to the bottom of the file under a `## Comments` heading

## When a skill says "publish to the issue tracker"

Create a new file under `docs/tickets/<feature-slug>/` (creating the directory if needed).

## When a skill says "fetch the relevant ticket"

Read the file at the referenced path. The user will normally pass the path or the issue number directly.

## When a skill says "close" or "resolve" a ticket

Set `Status: done` and commit, in the same commit as the work where possible.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a file with one **child** file per ticket.

- **Map**: `docs/tickets/<effort>/map.md` (the Notes / Decisions-so-far / Fog body).
- **Child ticket**: `docs/tickets/<effort>/issues/NN-<slug>.md`, numbered from `01`, with the question in the body. A `Type:` line records the ticket type (`research`/`prototype`/`grilling`/`task`); a `Status:` line records `claimed`/`resolved`.
- **Blocking**: a `Blocked by: NN, NN` line near the top. A ticket is unblocked when every file it lists is `resolved`.
- **Frontier**: scan `docs/tickets/<effort>/issues/` for files that are open, unblocked, and unclaimed; first by number wins.
- **Claim**: set `Status: claimed` and save before any work.
- **Resolve**: append the answer under an `## Answer` heading, set `Status: resolved`, then append a context pointer (gist + link) to the map's Decisions-so-far in `map.md`.
