# Slack Bridge and Merge Authority

Reviewing `Ready` PRs, diagnosing `Blocked` Tickets, and filing Requests currently require sitting at the terminal. We decided to add a zero-token **Slack Bridge** using Slack Socket Mode (requiring no ngrok or public server) that runs alongside `guild run --watch` on a laptop today or a lightweight VPS later. Inbound messages in a configured inbox channel run `guild request add` into the Backlog; outbound messages deliver `Ready` notifications (Evidence, Merge Danger, and 1-tap `[Merge PR]` / `[Hold]` buttons), `Blocked` 1-line diagnoses, and daily `guild today` digests. Merge authority stays strictly tiered: 1-tap Slack merge is allowed for `two-way` Doors, while `one-way` Doors still require GitHub review, and timed auto-merge (such as a 1-hour veto window for `two-way` PRs) stays locked until `guild stats` proves a sustained low revert rate (<5%). Any future external manager (such as a bot or **Domain Chief**) interacts strictly through the `guild` CLI and Backlog contract and can never bypass the independent Gate.

## Considered Options

- **Expose a public webhook server for Slack Events API**: Rejected because requiring ngrok or a public endpoint adds setup friction for a local-first Home.
- **Allow 1-tap Slack merge for all PRs including `one-way` Doors**: Rejected because destructive, schema-migrating, or external-facing changes need full GitHub diff review.
- **Enable timed auto-merge immediately**: Rejected because autonomous merging without empirical `guild stats` proof (<5% revert rate) risks silent regressions.

## Consequences

- The Master can file Requests and merge safe `two-way` PRs from Slack with zero LLM tokens spent on the bridge itself.
- External managers and future **Domain Chief** profiles remain bounded by the `guild` CLI and independent Gate.
