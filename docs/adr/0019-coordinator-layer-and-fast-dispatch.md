# Coordinator Layer, Headless Cloud Loop, and Fast-Dispatch

Guildhall v1's quality gates work well, but requiring a 20-30 minute upfront spec and Parent/child Ticket ceremony for every task caused the Master to bypass Guildhall for fast daily work. Meanwhile, orchestration UIs (T3 Code, OpenBot, Grok `@build`, Antigravity `/swarm`) now move faster than a solo builder can match. We decided to position Guildhall as the **timeless, agent-agnostic layer underneath orchestrators** - portable Project Brain, 0-token mechanical Gate, Evidence Packs, and thin 0-token Runner plumbing - and adopt a 5-step top-down architecture (Spec 0011):

1. **Public `.guild/` vs. Private Home Brain Split (Q1):** Public engineering rules (`PRINCIPLES.md`, `GOALS.md`, `preferences.md`) live inside each repo under `.guild/` so Cloud Workers and contributors read them directly. Private live state and memory (`notes.md`, `MEMORY.md`, `topics/`) stay in the private Home (`state/projects/<project>/`).
2. **Local Persistent Coordinator with Checkpoint & Rotate (Q2, Q6):** Each project gets 1 persistent local `agy` session managed by `guild coord <project>` (visible in `agy --resume` and `agy agentview`). The session stays alive during an active work block and rotates to a fresh session on `--new`, age > 24h, or high context usage after writing a 3-line checkpoint to `notes.md` and `MEMORY.md`.
3. **Split Cloud Gate + Local Independent Reviewer & Max 2 Retries (Q3, Q8, Q9):** GitHub Actions (`guild-gate.yml`) runs only 0-token mechanical checks + Playwright screenshots and uploads structured `gate-report.json`. The local thin Runner polls `gh` every 20-30s (0 tokens), routes exit `1` failures straight to `--resume <conversation_id>` (0 Reviewer tokens), runs the Independent Reviewer locally via existing `agy` login ($0 extra API cost) only after mechanical pass, routes Reviewer `must-fix` findings directly back to the Worker (0 Coordinator tokens), and caps auto-fix retries at **2** (infra exit `2` burns 0 retries).
4. **First-Class Fast-Dispatch & Per-Task Mode/Adapter (Q4, Q7):** Standalone lightweight tasks (`guild dispatch`) run without a mandatory Parent Ticket or spec doc; Parent + child Tickets remain optional for big/foundational work. Default worker mode (`cloud | local`) lives in `state/projects/<project>.json` and is overridable per task with `--mode` and `--adapter`.
5. **Top-Down Build Order & Backlog Cuts (Q5, Q10):** Fix P0 baseline bugs (Step 0) -> Layer 1 Coordinator & Brain -> Layer 2 Headless Cloud Worker Adapter -> Layer 3 Cloud Gate & Local Reviewer -> Layer 4 Thin Runner & Fast-Dispatch. Drop custom Slack media uploading (`rq-when-slack-bridge-is-connected-send-a-pr-8f`, freezing `guild bridge slack`) and defer OpenBot wiring, `guild retro`, and Parent Fuzz until Steps 0-4 are live.

## Considered Options

- **Commit all 5 brain files (`notes.md`, `MEMORY.md`, etc.) into public repos**: Rejected because private operational notes and personal context can accidentally leak into open-source repos.
- **Run a single permanent Coordinator session forever**: Rejected because context bloat degrades quality and increases token burn per turn.
- **Run the Independent Reviewer inside GitHub Actions using a paid API key**: Rejected to keep extra API cost at $0 by reusing the Master's existing local `agy` login.
- **Require Parent + child Tickets for every task (auto-generated silently)**: Rejected because standalone single-slice tasks are simpler, cheaper, and easier to inspect for everyday work.
- **Use Antigravity `/teamwork` or `/swarm` as the default execution engine**: Rejected for everyday work because `/teamwork` (5x-15x) and `/swarm` (2x-5x) burn far more of the ~12%/day AGY quota than a 0-token thin Runner + single Worker + post-Gate Reviewer (1x-1.5x).
- **Use a local webhook server/tunnel for Cloud Gate results**: Rejected because 0-token `gh` polling inside `guild run --watch` needs no public endpoint or extra infrastructure.

## Consequences

- Everyday tasks drop from 20-30 minutes of upfront ceremony to 0-30 seconds while keeping the exact same mechanical Gate and independent Reviewer standards.
- Public repos carry portable `.guild/` engineering rules and `guild-gate.yml` that work identically with Antigravity, T3 Code, OpenBot, or future Grok `@build`.
- Token burn stays minimal (~1x-1.5x) through 0-token plumbing, 0-token mechanical checks, Reviewer gating, and the max-2 retry cap.
