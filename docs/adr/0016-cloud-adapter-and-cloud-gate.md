# Cloud Adapter and Cloud Gate

Local Workers currently share a single serial Verifier queue on the Master's laptop, which bottlenecks parallel Ticket throughput. We decided to decouple Worker execution from Verification by introducing **Cloud Gate**: a ~25-line GitHub Actions workflow (`guild-gate.yml`) that runs `guild gate` (`red-on-base`, lint/config tamper rejection, `./verify`, Evidence upload) in parallel across `guild/*` branches at zero cost on public repos, emitting a compact `gate-report.json` artifact so `guild run --watch` or `workflow_run` can dispatch Attempt 2 (up to max 3 attempts). Alongside this, we define a vendor-neutral 3-action **Cloud Adapter** (`start`, `status`, `followup`) for official structured vendor cloud agents (Cursor Cloud REST API, Claude GitHub App / Cloud, Codex Cloud, and future headless `agy --print`), while keeping Local Workers + **Cloud Gate** as the near-term default and marking `agy --remote-agent` PTY screen-scraping as experimental due to high block rates from interactive TUI scraping.

## Considered Options

- **Keep all Verification on the laptop's serial Verifier queue**: Rejected because parallel Workers stall waiting for one local Verifier lock.
- **Host custom agent-execution containers in CI**: Rejected because maintaining custom agent-hosting CI scripts adds operational complexity and vendor lock-in compared to a 3-action vendor-neutral Cloud Adapter.
- **Promote `agy --remote-agent` PTY screen-scraping as the primary cloud path**: Rejected because scraping an interactive TUI is brittle and has a high block rate; it remains experimental until a structured headless mode (`agy --print`) exists.

## Consequences

- Public repositories get parallel, zero-cost **Cloud Gate** runs without starving the laptop's local Verifier queue.
- **Cloud Adapter** v2 isolates vendor-specific APIs behind `start`, `status`, and `followup`, keeping the Runner and Gate vendor-neutral.

## Amendment (2026-12-30)

The installed `agy` CLI now supports headless remote-agent execution with structured output and session resume (`agy --remote-agent --project <name> -p "<prompt>" --output-format json --resume <conversation_id> --print-timeout <dur>`). This supersedes PTY screen-scraping as the primary `agy` `CloudAdapter` implementation (pending live smoke-test verification in Step 2 of Spec 0011). See ADR 0019 for the full Coordinator, Cloud Gate, local Independent Reviewer, and Fast-Dispatch architecture.
