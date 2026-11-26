# 07: Workers never start servers

**What to build:** only the Verifier starts a Project's app. Two Workers starting herald on its fixed ports would clash, and a server left running holds memory on an 8 GB machine. A Project lists the commands that start its servers in a file beside its lint config (`checks/`); the shell-command Rail denies any Worker command matching that list, with the reason "the Verifier starts the app; run the tests instead". When a Worker exits, the Runner stops every process still running in that Worker's Box, so nothing it started outlives it. The Builder and Check-maker Roles say the same in one line.

**Blocked by:** 06

**Status:** done

**Model hint:** haiku, checked by the Chief

**Copy-from:** `guild/src/hook/pre-tool-use.ts` and how it reads the Project's `checks/lint.json` (a per-Project list from the Project's own folder), `guild/src/process-group.ts` (stopping a process group), `guild/test/runner-hard-stop.test.ts`.

**Seam:** hook JSON sent into the PreToolUse Rail with a fixture Project's server list, and `guild run` with a stub Worker that leaves a background process running when it exits. Catches: a listed server command allowed, an ordinary test command denied, a Project with no list denying anything, a background process outliving its Worker. Misses: a server started in a way the list does not name (the Runner's stop at exit is the backstop).

- [x] A shell command matching the Project's server list is denied with the reason, for every Role
- [x] Test, lint and typecheck commands are still allowed
- [x] A Project with no server list gets no denials from this Rail
- [x] A background process a stub Worker leaves behind is gone, with its process group, once the Worker exits
- [x] `roles/builder.md` and `roles/check-maker.md` each say the Verifier starts the app, in one line, within their line caps
- [x] `npm test` passes

## Comments

Done 2026-11-26 (Haiku builder). Server list: `checks/servers.json` (`{"servers": [...]}`), read by `guild/src/hook/servers.ts`; a shell command is denied for every Role when its words contain an entry's words in a row (whole words; `npm run dev:api` does not match `npm run dev`). Malformed file: every shell command denied, the reason names the file. Leftover processes: `runWorker` sets `stopGroupOnExit`, so the Worker's group gets SIGTERM (then SIGKILL after 5 s) when the Worker exits. Tests added: `guild/test/rail-servers.test.ts` (4), `guild/test/runner-worker-exit.test.ts` (1); the stub adapter gained `STUB_BACKGROUND`. Full `npm test`: 332 tests, 332 pass, 0 fail, 418.8 s.
Review fixes 2026-11-26: (1) the server list is read from checks/servers.json at the Ticket's base commit by the Runner (guild/src/runner-servers.ts) and passed to the Worker as GUILD_SERVERS; the Rail never opens the worktree's file, so deleting, linking or replacing it changes nothing; a list at base that is not a regular file, over 16 KB, or not valid Blocks the Ticket before its Worker starts, naming the file; no list at base means no denials. (2) the Runner awaits the group stop when a Worker exits (exec's finish waits for stopGroup; stopGroup waits for the group to be gone after SIGKILL), so a leftover that ignores SIGTERM and has closed its pipes is gone before the Worker step ends. (3) matching only at a command start: the first word of each segment (split at ; & | ( ) backticks and newlines, so && and $( start one), and the word after each wrapper (nohup, exec, time, npx, bash, sh, python/python3 with -m, env with VAR=x, uv run, poetry run), options skipped, quoted text opaque, path words compared by basename. The list is a guard, not a sandbox; the stop at Worker exit is the backstop. (4) AGENTS.md: the ticket 07 Built entry now follows ticket 06's. Tests: rail-servers.test.ts (5), runner-servers-base.test.ts (6), runner-worker-exit.test.ts (2). Full npm test after these fixes: 340 tests, 340 pass, 0 fail, 407.6 s.
