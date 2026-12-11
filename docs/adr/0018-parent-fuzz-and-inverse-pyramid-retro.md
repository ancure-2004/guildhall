# Parent Fuzz and Inverse-Pyramid Retro

Two gaps remain in the outer loop: (1) child Tickets pass their own Seam tests, but end-to-end user flows across a finished **Parent Ticket** can still break after landing on `main`, and (2) repeated Reviewer `must-fix` findings, CI failures, and `Blocked` Tickets are not systematically promoted into mechanical Checks.

- **Decision A (Parent Fuzz)**: Exploratory browser QA runs at the **Parent Ticket** level (not on every child Ticket) when the last child Ticket lands on `main`, if the Parent Ticket opts in (`fuzz: yes`). A capped Playwright walk tests the full end-to-end feature like a real user: a clean pass auto-closes the Parent Ticket, while a bug creates a **Draft Fix Ticket** with screenshot or recording Evidence and pings Slack once for 1-tap `[Approve & Run]` without requiring a new grilling session.
- **Decision B (Weekly Retro)**: `guild retro` inspects 4 structured signals - Reviewer `must-fix` patterns, past CI failures, `Blocked` Tickets (root cause + resolution), and Worker `Found problem`s - plus stale PRs and lint allowlist drift, proposing **Check** Tickets that promote soft prose rules into hard mechanical rules up the Inverse Pyramid (codebase structure -> types -> lint/Checks -> tests) for Master approval. Exact structured log depth and schema are deferred to Phase 2 Ticket planning after analyzing existing `retro` and `pstack` gardening skills.

## Considered Options

- **Run exploratory browser fuzzing on every child Ticket**: Rejected because it is slow, noisy on incomplete slices, and duplicates child Seam tests.
- **Keep Weekly Retro as a manual prose summary**: Rejected because prose reminders decay; only promoting recurring failures into mechanical **Check** Tickets makes mistakes impossible to land.

## Consequences

- End-to-end regressions on multi-Ticket features are caught automatically at Parent completion with zero extra grilling overhead.
- The Home's rule set steadily hardens from prose into mechanical **Check**s over time.
