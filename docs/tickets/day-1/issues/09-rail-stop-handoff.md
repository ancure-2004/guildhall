# 09: Rail: Stop hand-off

**What to build:** when a Worker says it is done, completion is handed to the Gate instead of being accepted (ADR 0002).

**Blocked by:** 07

**Status:** ready-for-agent

**Model hint:** opus

- [ ] The Stop hook routes to the Gate entry point in `guild`
- [ ] **Stub:** the Gate only records "gate requested" for the Ticket and returns; the real Gate is Day 3
- [ ] A Worker's own claim of verification is never recorded as a pass
