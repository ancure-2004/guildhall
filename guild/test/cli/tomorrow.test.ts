/** `guild tomorrow`: save, show, and clear plain-text notes shown by `guild today`. */
import assert from "node:assert/strict";
import { runGuild, test } from "../harness.ts";
import { setup, today } from "../runner-setup.ts";

test("guild tomorrow adds, appends, shows, rejects empty input, and clears notes", async () => {
  const t = setup();

  const empty = await runGuild(["tomorrow"], { env: t.env });
  assert.equal(empty.code, 0);
  assert.equal(empty.stdout.trim(), "No notes for tomorrow.");

  const blank = await runGuild(["tomorrow", "   "], { env: t.env });
  assert.notEqual(blank.code, 0);

  const first = await runGuild(["tomorrow", "  Check PR #42  "], { env: t.env });
  assert.equal(first.code, 0);

  const second = await runGuild(["tomorrow", "Review weekly plan"], { env: t.env });
  assert.equal(second.code, 0);

  const shown = await runGuild(["tomorrow"], { env: t.env });
  assert.equal(shown.code, 0);
  assert.equal(shown.stdout.trim(), "Check PR #42\nReview weekly plan");

  const cleared = await runGuild(["tomorrow", "--clear"], { env: t.env });
  assert.equal(cleared.code, 0);

  const afterClear = await runGuild(["tomorrow"], { env: t.env });
  assert.equal(afterClear.code, 0);
  assert.equal(afterClear.stdout.trim(), "No notes for tomorrow.");
});

test("guild today shows Notes for today when tomorrow.md has lines and omits it when empty", async () => {
  const t = setup();

  const withoutNotes = await today(t.env, "herald");
  assert.doesNotMatch(withoutNotes.all, /^Notes for today:/m);

  await runGuild(["tomorrow", "Finish ticket T-01"], { env: t.env });
  await runGuild(["tomorrow", "Sync vault"], { env: t.env });

  const withNotes = await today(t.env, "herald");
  assert.match(withNotes.all, /Ticket copies: none\n\nNotes for today:\n {2}Finish ticket T-01\n {2}Sync vault\n/);

  await runGuild(["tomorrow", "--clear"], { env: t.env });
  const afterClear = await today(t.env, "herald");
  assert.doesNotMatch(afterClear.all, /^Notes for today:/m);
});
