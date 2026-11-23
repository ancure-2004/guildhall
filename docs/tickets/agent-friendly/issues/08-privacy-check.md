# 08: The pre-commit hook refuses private words

**What to build:** sweep item N4 (ticket 06). `AGENTS.md` (Privacy) says committed files carry no names, clients, prices or settings from the private paths; only the paths are held today (`.gitignore`). A new command `guild privacy-check` reads the staged content of every staged file and refuses the commit when it contains a word or phrase from the Master's private list, printing `file:line` and what to do. The list is `<Home>/.private-words` (gitignored; one word or phrase per line, `#` comments), or `GUILD_PRIVATE_WORDS=<file>`. The pre-commit hook runs it before the tests.

**Blocked by:** 06

**Status:** done

**Model hint:** opus

**Copy from:** `guild/src/commands/home-rail.ts`

- [x] A staged file with a listed word (any case, whole word or phrase) fails with `file:line` and a message pointing at AGENTS.md Privacy
- [x] Only staged content counts: a word only in the working copy, or inside a longer word, passes
- [x] No list: exit 0 with one stderr line saying nothing was checked and how to start the list
- [x] Binary files are skipped
- [x] `.githooks/pre-commit` runs it before git's env vars are cleared (so `git commit -a` checks the right index) and before `npm test`
- [x] `.private-words` is gitignored
- [x] Tests only through the `guild` seam

## Comments
- The list starts empty: until the Master writes `.private-words`, every commit prints one line saying nothing was checked. The check reads `git show :<file>` (the index the commit uses), whole words and phrases in any case (Unicode letters and digits as word characters), and skips files holding a NUL byte.
