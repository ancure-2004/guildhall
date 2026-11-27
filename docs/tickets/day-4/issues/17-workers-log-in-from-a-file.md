# 17: Workers log in from a file

**What to build:** agy Workers and the Reviewer stay logged in inside the Box without the desktop keyring. agy keeps its login in the desktop keyring, which it reaches over the session message bus; ticket 14 hides that bus from every Box, because boxed code could use it to start any command outside the Box (proved by ticket 14's security review). The real agy check of 2026-11-27 (PROOF-02) showed the result: agy asked for a Google sign-in inside the Box and timed out, three times. agy can keep its login in a file instead (`AGY_CLI_FORCE_FILE_TOKEN_STORAGE`). This ticket:
- gives Guild its own agy login folder in the Home's private state (never committed), made once by the Master with one interactive login using that switch (the Chief gives the exact command; `guild` prints it when the folder is missing);
- copies only the login file(s) from that folder into each Worker's and Reviewer's throwaway agy copy, read-only, and sets the switch in their environment;
- refuses to start a Worker, with one line saying how to log in, when the Guild login is missing or expired, instead of letting agy wait 60 s for a browser sign-in.
The desktop keyring and the session bus stay hidden. This is also how cloud Workers will log in later (no desktop keyring there). The Master approved the design on 2026-11-27.

**Blocked by:** 14

**Status:** ready-for-human (built; awaiting the Chief's review and the Master's agy login)

**Model hint:** haiku, checked by the Chief, plus a security review (it handles a login token)

**Copy-from:** `adapters/agy/worker.ts` and `adapters/agy/agy-state.ts` (the throwaway agy copy and what it holds), `adapters/agy/FACTS.md` (agy's login facts; add the file-login facts with evidence).

**Seam:** `guild run` with the real Adapter against a fake agy that succeeds only when the switch is set and a login file is present in its copy, and the Adapter's own tests for the copy's contents. Catches: the keyring or bus reached instead of the file, the login file missing from the copy or writable there, a missing login waiting instead of refusing, the login file leaking into Evidence, logs or the Ticket's copy. Misses: the real Google login (the Chief's agy check reruns PROOF-02).

- [x] With the Guild login present, a Worker and the Reviewer start inside the Box with the switch set and only the login file(s) copied in, read-only
- [x] With it missing, no Worker starts; the Ticket is Blocked with one line naming the login command
- [x] The session bus and keyring stay hidden from every Box (ticket 14's tests still pass)
- [x] The login file never appears in Evidence, logs, the Ticket's copy or anything committed
- [x] FACTS.md records where agy keeps a file login and how the switch behaves, with evidence
- [ ] The Chief's rerun of PROOF-02 with real agy is held, with a readable review (noted in the Comments)
- [ ] `npm test` passes
