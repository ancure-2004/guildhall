/** The agy Adapter as the Reviewer's (day-4 ticket 09): the Ticket's copy bound read-only, the review folder read-only, and a prompt naming the diff. */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "./harness.ts";
import { agyArgs, bindAt, bwrapArgs, binds, fixture, runWorker } from "./agy-worker-fixture.ts";

test("a Reviewer's Ticket copy is bound read-only, and the Worker is started with the reviewer Role, its model and a prompt naming the diff", () => {
  const f = fixture(1, { GUILD_ROLE: "reviewer", GUILD_MODEL: "gemini-4-hydrogen-medium" });
  const reviewDir = join(f.root, "runs", "H-02", "review-1");
  mkdirSync(join(reviewDir, "state"), { recursive: true });
  f.env.GUILD_REVIEW_DIR = reviewDir;
  f.env.GUILD_STATE = join(reviewDir, "state");
  f.env.GUILD_RECORDS = reviewDir;
  delete f.env.GUILD_PLAYBOOK;
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const args = bwrapArgs(f);
  assert.ok(bindAt(args, "--ro-bind", f.copy, f.copy) >= 0, "the copy is read-only");
  assert.equal(binds(f).some(([src]) => src === f.copy), false, "the copy is not writable");
  assert.ok(bindAt(args, "--ro-bind", reviewDir, reviewDir) >= 0, "the review folder is read-only");
  assert.ok(binds(f).some(([src, dst]) => src === f.env.GUILD_STATE && dst === src), "its own state folder is writable");
  const agy = agyArgs(f);
  assert.deepEqual(agy.slice(0, 6), ["agy", "--new-project", "--agent", "reviewer", "--model", "gemini-4-hydrogen-medium"]);
  const prompt = agy.at(-1) ?? "";
  assert.ok(prompt.includes(join(reviewDir, "diff.patch")), prompt);
  assert.ok(prompt.includes("standards/base.md"), prompt);
});

test("a Reviewer without GUILD_REVIEW_DIR refuses in one line and starts nothing", () => {
  const f = fixture(1, { GUILD_ROLE: "reviewer" });
  const r = runWorker(f);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /GUILD_REVIEW_DIR is not set/);
});

test("a Builder given a must-fix list is told to read it first", () => {
  const f = fixture(2, { GUILD_ATTEMPT: "2" });
  f.env.GUILD_MUST_FIX = join(f.root, "must-fix.md");
  assert.equal(runWorker(f).status, 0);
  assert.match(agyArgs(f).at(-1) ?? "", /Reviewer asked for changes; read its must-fix list first/);
});
