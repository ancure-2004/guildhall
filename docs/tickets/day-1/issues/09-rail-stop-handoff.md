# 09: Rail: Stop hand-off

**What to build:** when a Worker says it is done, completion is handed to the Gate instead of being accepted (ADR 0002).

**Blocked by:** 07

**Status:** done

**Model hint:** opus

- [x] The Stop hook routes to the Gate entry point in `guild`
- [x] **Stub:** the Gate only records "gate requested" for the Ticket and returns; the real Gate is Day 3
- [x] A Worker's own claim of verification is never recorded as a pass

## Comments

- Entry point: `guild hook stop` (`guild/src/hook/stop.ts`) calls the Gate entry point `requestGate` in `guild/src/gate.ts`. Registered with one line in `HANDLERS`; no `FAIL_CLOSED` entry, so unreadable input answers `{}` (the Worker stops, nothing is recorded, so nothing can become Ready).
- **Stub:** the Gate only appends `{at, ticket, role, cwd, conversationId, status: "gate requested"}` to `state/gate-requests.jsonl` in the Home (gitignored); `GUILD_STATE=<dir>` overrides the folder (tests always do). It always lets the Worker stop. The real Gate (Day 3) replaces the body of `requestGate` and may return `refused` with a reason.
- A Worker's claim is never a pass: `requestGate` takes only the Ticket, Role, cwd and conversation id, never the payload's text or any Worker-supplied status. Tested with a payload that claims "verified"/"pass".
- The Ticket id comes from `GUILD_TICKET`, set at launch like `GUILD_ROLE` (`GUILD_ROLE=builder GUILD_TICKET=<id> agy --agent builder`); ticket 10 must set it. **When `GUILD_TICKET` is missing or empty, nothing is handed to the Gate, the stop is allowed (`{}`) and stderr says why.** Refusing the stop instead would loop a Worker that can never fix it; no record means no Ticket can be Ready, so this fails safe.
- Only `terminationReason: NO_TOOL_CALL` (or no reason given) counts as "I'm done". `USER_CANCELED`, `ERROR`, `MAX_INVOCATIONS` and any other reason answer `{}` and record nothing.
- Loop guard: guild answers `{"decision":"continue","reason":...}` only when the Gate refuses and `continuationActive` is not `true`; inside a continuation it records the request and lets the Worker stop. The stub never refuses, so today guild never sends `continue`. Day 3 should bound retries by the Worker's 3 attempts, not by this flag alone.
- **Unconfirmed:** that agy hook subprocesses inherit `GUILD_TICKET` from the launch env, and the exact `terminationReason` values (from agy built-in agy-customizations skill, docs/hooks.md). Check in ticket 12.
- Ticket 13 gave the Gate its first check (changed files vs the Role's allowed files, base from `GUILD_BASE`), so it now refuses and guild does send `continue`, still once per the guard above. See ticket 13 Comments.
