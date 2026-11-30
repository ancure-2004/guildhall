import { test } from "../harness.ts";
import assert from "node:assert/strict";
import { finalMessage, notified, passingChange, queue, runner, setup, today, workerChanges } from "../runner-setup.ts";

/** Run one Ticket whose final message is `text`: its Project section, and what was notified. */
async function filedFrom(text: string): Promise<{ section: string; sent: string[]; stdout: string }> {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  finalMessage(t, text);
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const { section } = await today(t.env, "herald");
  return { section, sent: notified(t), stdout: r.stdout };
}

/** Exactly these items are filed for H-02, each once, and nothing else is. */
function assertFiled(section: string, items: string[]): void {
  for (const item of items) assert.ok(section.includes(`${item} (found by Ticket H-02)`), `filed: ${item}\n${section}`);
  assert.equal(section.split("(found by Ticket H-02)").length - 1, items.length, `exactly ${items.length} items filed\n${section}`);
}

test("'- ', '* ' and '+ ' bullets are items", async () => {
  const { section } = await filedFrom("FOUND (not fixed)\n- dash item\n* star item\n+ plus item\n");
  assertFiled(section, ["dash item", "star item", "plus item"]);
});

test("numbered items, '1.' and '1)', are items", async () => {
  const { section } = await filedFrom("FOUND (not fixed)\n1. first numbered\n2) second numbered\n");
  assertFiled(section, ["first numbered", "second numbered"]);
});

test("plain non-empty lines under the heading are items", async () => {
  const { section } = await filedFrom("FOUND (not fixed)\nA plain line item\nAnother plain line\n");
  assertFiled(section, ["A plain line item", "Another plain line"]);
});

test("'1. **[urgent]** ...' is urgent: it notifies at once, before the run-end notification", async () => {
  const { section, sent } = await filedFrom("FOUND (not fixed)\n1. **[urgent]** Deleting a row loses data\n");
  assertFiled(section, ["Deleting a row loses data"]);
  const urgent = sent.indexOf("Guildhall: urgent problem found|H-02: Deleting a row loses data");
  const end = sent.findIndex((n) => n.startsWith("Guildhall: run finished|"));
  assert.ok(urgent >= 0 && urgent < end, sent.join("\n"));
  assert.equal(sent.filter((n) => n.startsWith("Guildhall: run finished|")).length, 1);
});

test("the urgent tag wrapped in _ or ** markers, and a whole item in ** markers, are read", async () => {
  const { section, sent } = await filedFrom(
    "FOUND (not fixed)\n- _[urgent]_ underscore tag item\n- **[urgent] whole item bold tag**\n- **plain bold item**\n",
  );
  assertFiled(section, ["underscore tag item", "whole item bold tag", "plain bold item"]);
  assert.equal(sent.filter((n) => n.startsWith("Guildhall: urgent problem found|")).length, 2, sent.join("\n"));
});

test("lines inside a code fence are not items", async () => {
  const { section } = await filedFrom("FOUND (not fixed)\n- real item\n```\n- not an item inside a fence\n```\n- after the fence\n");
  assertFiled(section, ["real item", "after the fence"]);
});

test("an indented line continues the item above it, also after a blank line", async () => {
  const { section } = await filedFrom("FOUND (not fixed)\n- item start\n  continued here\n\n  indented after blank\n");
  assertFiled(section, ["item start continued here indented after blank"]);
});

test("the section ends at the next heading", async () => {
  const { section } = await filedFrom("FOUND (not fixed)\n- before heading\n## Next section\n- after heading\n");
  assertFiled(section, ["before heading"]);
});

test("the section ends at a blank line followed by prose", async () => {
  const { section } = await filedFrom("FOUND (not fixed)\n- kept item\n\nA prose paragraph after a blank.\n- not an item\n");
  assertFiled(section, ["kept item"]);
});

test("a line ending with a colon that is not an item ends the section", async () => {
  const { section } = await filedFrom("FOUND (not fixed)\n- kept colon item\nNotes below:\n- not filed\n");
  assertFiled(section, ["kept colon item"]);
});

test("'none', 'nothing' and 'n/a' items are ignored", async () => {
  const { section } = await filedFrom("FOUND (not fixed)\n- none\n- Nothing.\n- n/a\n- real one\n");
  assertFiled(section, ["real one"]);
});
