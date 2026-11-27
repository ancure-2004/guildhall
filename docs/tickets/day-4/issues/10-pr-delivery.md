# 10: PR delivery

**What to build:** a reviewed Ticket becomes an open PR, opened by a script at zero tokens (no `no-mistakes`). The Runner pushes the Ticket's branch, uploads the Verifier's screenshots for the touched journeys to the private Evidence repo (named in the Home's private config, never in a committed file), and opens the PR with `gh` against the Project's main branch. The PR body is filled from a fixed template shaped once by Matt's `pr` skill, in this order:
1. **Summary:** the Builder's PR summary.
2. **Evidence:** the red-on-base tests as before (fails on base) and after (passes on the branch), the screenshots, the Verifier result.
3. **Merge Danger:** the door (from the Ticket header, made stricter by the Reviewer if it said so), blast radius, what could break, the one fact it is safe because of.
4. **Acceptance criteria** with pass/fail.
5. **Reviewer suggestions** as notes.
6. **The local Evidence path.**

Before anything leaves the machine, the privacy check runs over the diff and the PR body; a private word Blocks the Ticket and nothing is pushed. Then the Ticket is Ready with the PR link in the Backlog and the outcome log, and the Runner deletes the Ticket's copy (the branch is on GitHub). The Ticket header gains `door: one-way | two-way` (required) and `visual: yes | no` (default no). The Runner never merges. The push never trusts the Ticket's copy's own git config: the URL, refspec and settings that could run commands are given on the command line (ticket 16). Two rules from ticket 16: (1) the GitHub login for the push comes from the Home (for example `gh`'s credential helper named on the command line), never from the copy; a public `origin` fetches without one. (2) What is pushed is exactly what the Gate checked: the pushed tree is re-checked against the base the same way the Gate's changed-files list is made (a file the Worker force-added past the base's `.gitignore` is refused), or the push is built from that list.

**Blocked by:** 09, 18

**Status:** ready-for-human (built, reviewed, security re-reviewed; `npm test` runs with the push after 11)

**Model hint:** sonnet (pushes to public repos; the privacy check is security work), checked by the Chief, plus a security review

**Copy-from:** `guild/src/commands/privacy-check.ts` (the privacy check), `guild/src/ticket.ts` (the Ticket header), `guild/src/runner-ticket.ts` (how a Ticket ends), and the `pr` skill (`mattpocock-skills`) for the template only.

**Seam:** `guild run` against a fixture Project with a local bare repo as its remote and a stub in place of `gh` and the image upload, recording what they were asked to do. Catches: a push before the privacy check, a private word in the diff or body that still gets pushed, a body section missing or out of order, a Ticket marked Ready with no PR, a copy kept after Ready or deleted after a failed push, a header without `door`. Misses: GitHub's real rendering of the images (ticket 13).

- [x] A reviewed Ticket's branch is pushed and one PR opened, with the body sections in the order above
- [x] A private word in the diff or the body Blocks the Ticket and nothing is pushed or opened
- [x] Screenshots go to the Evidence repo and the body links them; none are committed to the Project
- [x] The Ticket is Ready with its PR link in the Backlog and the outcome line
- [x] After Ready the Ticket's copy is gone and the branch is kept; a failed push or PR keeps the copy and Blocks with the reason
- [x] `guild ticket add` refuses a Ticket without `door`; `visual` defaults to no
- [x] Nothing in the Runner can merge a PR
- [x] Text from Workers (the PR summary, the Reviewer's findings) goes into the body only through the fixed template, with absolute paths stripped, and the privacy check runs over the finished body (ticket 09's security review)
- [x] A force-added file the Gate never checked is refused before the push, and the push uses no login or setting from the Ticket's copy
- [ ] `npm test` passes

## Comments

- Review fixes (Chief's review and security review): the branch is bundled inside the Box (nothing outside it reads the copy's `.git`); every commit is checked against the Gate's list (straight history, no link, submodule, `.git`, `.github/` or `.gitmodules` path) and every blob of every commit is read in full for the private list and local folder paths (binary, other encodings, oversize Blocks); the raw Worker text and the screenshots' bytes are checked too; Worker text cannot auto-link or close an issue; only github.com is pushed to; screenshots only for `visual: yes` Tickets and only with matching magic bytes; acceptance criteria are listed, not marked pass; a failure after the push says how to recover (delete the remote branch or open the PR by hand). `.github/**` and `.gitmodules` are denied to every Role. Not tested: the 200 MB bundle and 20 MB blob caps (a test would need a huge file), and a non-github https `origin` (the Runner fetches `origin` first, so the fixture cannot have one).
- Second review round: a commit message that would close an issue, link a reference or mention someone Blocks (naming the commit); the raw commit object is scanned; at most 100 commits; only a v2 bundle is read; git and gh output naming a private word is withheld from Block reasons; `delivery-*` folders are swept after each Attempt and before a bundle. Not tested: the v2 header check and the leftover sweep (the Box cannot be made to write a bad bundle or a stray folder from a Seam test).
