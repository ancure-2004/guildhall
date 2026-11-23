# 12: Manual real-agy smoke test

**What to build:** one cheap, manual run of real agy through the installed Adapter, to confirm the hooks fire and a Role agent starts. Uses a little quota, so the Master runs it.

**Blocked by:** 01-11

**Status:** ready-for-human

**On hold:** the Master decides whether and when to run this after 01-11 are done.

- [ ] Plan for the run agreed with the Master first
- [ ] Hooks still run in the mode headless Workers use (auto-approve / `--dangerously-skip-permissions`)
- [ ] Does `agy --sandbox` stop shell commands from writing outside the workspace (e.g. into `~/.gemini`)? If yes, Workers always launch with it: that is the real lock on the guards, not the text pattern
- [ ] Does agy read hooks once at session start, or re-read them on every call? (decides whether deleting the hook file mid-run switches the guards off)
