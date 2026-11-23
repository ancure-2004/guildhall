# 10: agy Adapter

**What to build:** one command, `guild adapter install agy`, wires the Home into agy: it registers the three Rails as agy hooks, creates one agy custom agent per Role (so `agy --agent <role>` works), and links the Home's `skills/` into agy's and Claude Code's skill folders. Running it twice changes nothing.

**Blocked by:** 04, 07, 08, 09

**Status:** ready-for-agent

**Model hint:** opus

- [ ] Tested against a temporary home folder, never the real one, with no agy calls
- [ ] Idempotent: a second run reports no changes
- [ ] Never writes the Google login or any credentials anywhere (spec story 78)
- [ ] agy's hook and agent file formats are confirmed from agy's own docs or files, and the source is noted in Comments
