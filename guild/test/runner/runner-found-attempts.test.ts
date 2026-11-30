import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, makeDiff } from "../harness.ts";
import { finalMessage, notified, queue, runner, setup, today } from "../runner-setup.ts";

test("a Ticket with three Attempts files only the third Attempt's FOUND items, each once", async () => {
  const t = setup();
  await queue(t);
  /** Attempts 1 and 2 fail at the Gate (the fake Verifier exits 1); Attempt 3 passes. Each Attempt changes its own file. */
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, { "src/one.ts": "export const one = 1;\n" }));
  writeFileSync(join(t.diffs, "H-02.attempt-2.diff"), makeDiff(t.fixture, { "src/two.ts": "export const two = 2;\n" }));
  writeFileSync(join(t.diffs, "H-02.attempt-3.diff"), makeDiff(t.fixture, { "src/three.ts": "export const three = 3;\n" }));
  t.fixture.setVerifierExits(1, 1, 0);
  finalMessage(t, "FOUND (not fixed)\n- Found in attempt one\n- Shared note\n", "H-02", 1);
  finalMessage(t, "FOUND (not fixed)\n- Found in attempt two\n- Shared note\n", "H-02", 2);
  finalMessage(t, "FOUND (not fixed)\n- Shared note\n- Found in attempt three\n", "H-02", 3);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: found: Found in attempt three/);
  assert.doesNotMatch(r.stdout, /found: Found in attempt one/);
  assert.doesNotMatch(r.stdout, /found: Found in attempt two/);
  const { section } = await today(t.env, "herald");
  assert.equal(section.split("Shared note (found by Ticket H-02)").length - 1, 1, section);
  assert.equal(section.split("Found in attempt three (found by Ticket H-02)").length - 1, 1, section);
  assert.doesNotMatch(section, /Found in attempt one/);
  assert.doesNotMatch(section, /Found in attempt two/);
  assert.deepEqual(notified(t), ["Guildhall: run finished|1 held, 0 Blocked, 2 problems found (0 urgent)"]);
});

test("an [urgent] item that only an earlier Attempt listed sends no notification", async () => {
  const t = setup();
  await queue(t);
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, { "src/one.ts": "export const one = 1;\n" }));
  writeFileSync(join(t.diffs, "H-02.attempt-2.diff"), makeDiff(t.fixture, { "src/two.ts": "export const two = 2;\n" }));
  t.fixture.setVerifierExits(1, 0);
  finalMessage(t, "FOUND (not fixed)\n- [urgent] Early urgent item\n", "H-02", 1);
  finalMessage(t, "FOUND (not fixed)\n- Plain last note\n", "H-02", 2);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(notified(t), ["Guildhall: run finished|1 held, 0 Blocked, 1 problem found (0 urgent)"]);
  const { section } = await today(t.env, "herald");
  assert.doesNotMatch(section, /Early urgent item/);
  assert.match(section, /Plain last note \(found by Ticket H-02\)/);
});
