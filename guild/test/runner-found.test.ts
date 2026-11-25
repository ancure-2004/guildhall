import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeDiff } from "./harness.ts";
import { notifications, passingChange, queue, runner, setup, today, workerChanges, type Run } from "./runner-setup.ts";

/** Give the stub Adapter a final message for one Ticket (its FOUND section), for one Attempt or every Attempt. */
function finalMessage(t: Run, text: string, id = "H-02", attempt?: number): void {
  const name = attempt === undefined ? `${id}.final.md` : `${id}.attempt-${attempt}.final.md`;
  writeFileSync(join(t.diffs, name), text);
}

test("each FOUND item becomes a Request for the Ticket's Project, tagged with the finding Ticket", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  finalMessage(t, "Done.\n\nFOUND (not fixed)\n- Tighten the seam for widgets\n- Rename the old helper\n");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: found: Tighten the seam for widgets/);
  assert.match(r.stdout, /H-02: found: Rename the old helper/);

  const { section } = await today(t.env, "herald");
  assert.match(section, /Tighten the seam for widgets \(found by Ticket H-02\)/);
  assert.match(section, /Rename the old helper \(found by Ticket H-02\)/);
});

test("an [urgent] item sends one notification at once, before the end-of-run notification", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  finalMessage(t, "FOUND (not fixed)\n- [urgent] Deleting a row loses data in src/a.ts\n- A plain note\n");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const sent = notifications(t);
  assert.deepEqual(sent, [
    "Guildhall: urgent problem found|H-02: Deleting a row loses data in src/a.ts",
    "Guildhall: run finished|1 held, 0 Blocked, 2 problems found (1 urgent)",
  ]);
  const { section } = await today(t.env, "herald");
  assert.match(section, /Deleting a row loses data in src\/a\.ts \(found by Ticket H-02\)/);
  assert.doesNotMatch(section, /\[urgent\]/);
});

test("no FOUND section files nothing; the run still reports its count, and an empty run sends nothing", async () => {
  const t = setup();
  const idle = await runner(t);
  assert.equal(idle.code, 0, idle.stderr);
  assert.deepEqual(notifications(t), [], "no Ticket was worked, so no notification");

  await queue(t);
  workerChanges(t, passingChange);
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const { section } = await today(t.env, "herald");
  assert.doesNotMatch(section, /found by Ticket/);
  assert.deepEqual(notifications(t), ["Guildhall: run finished|1 held, 0 Blocked, 0 problems found (0 urgent)"]);
});

test("the end-of-run notification counts held and Blocked Tickets and the FOUND items filed", async () => {
  const t = setup();
  await queue(t, "H-02");
  await queue(t, "H-03");
  workerChanges(t, passingChange, "H-02");
  finalMessage(t, "FOUND (not fixed)\n- Tidy the helper\n- [urgent] Token is printed to the log\n", "H-02");
  /** H-03 changes a file the builder Role may not touch, so its Gate refuses every Attempt and it is Blocked. */
  workerChanges(t, { "verifier/note.txt": "not mine\n" }, "H-03");
  finalMessage(t, "FOUND (not fixed)\n- The Verifier has a stale step\n", "H-03");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-03: blocked/);
  const sent = notifications(t);
  assert.equal(sent.at(-1), "Guildhall: run finished|1 held, 1 Blocked, 3 problems found (1 urgent)");
});

test("the same item repeated by a later Attempt of one Ticket is filed once", async () => {
  const t = setup();
  await queue(t);
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, passingChange));
  t.fixture.setVerifierExits(1, 0);
  finalMessage(t, "FOUND (not fixed)\n- Same note\n", "H-02", 1);
  finalMessage(t, "FOUND (not fixed)\n- Same note\n- New note\n", "H-02", 2);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.split("H-02: found: Same note").length - 1, 1);
  const { section } = await today(t.env, "herald");
  assert.equal(section.split("Same note (found by Ticket H-02)").length - 1, 1);
  assert.equal(section.split("New note (found by Ticket H-02)").length - 1, 1);
  assert.deepEqual(notifications(t), ["Guildhall: run finished|1 held, 0 Blocked, 2 problems found (0 urgent)"]);
});

test("prose mentioning found, and a list that ends at prose, is not parsed as FOUND items", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  finalMessage(
    t,
    [
      "I found the seam fine while reading.",
      "- a bullet before any heading, not an item",
      "",
      "The FOUND (not fixed) section below is the only list.",
      "",
      "## FOUND (not fixed):",
      "- Real item from the section",
      "  continued on an indented line",
      "We found things here too, a prose line that ends the list.",
      "- Not an item after the prose",
      "",
    ].join("\n"),
  );

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const { section } = await today(t.env, "herald");
  assert.match(section, /Real item from the section continued on an indented line \(found by Ticket H-02\)/);
  assert.doesNotMatch(section, /Not an item after the prose/);
  assert.doesNotMatch(section, /a bullet before any heading/);
  assert.match(r.stdout, /H-02: found: Real item from the section continued on an indented line/);
  assert.deepEqual(notifications(t), ["Guildhall: run finished|1 held, 0 Blocked, 1 problem found (0 urgent)"]);
});
