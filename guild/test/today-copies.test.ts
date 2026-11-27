/** `guild today` shows how many Ticket copies exist and the disk they use (day-4 ticket 11). */
import assert from "node:assert/strict";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, tempDir } from "./harness.ts";
import { setup, today } from "./runner-setup.ts";

test("guild today counts the Ticket copies and their disk use, never following a link, and not counting the Master's copy", async () => {
  const t = setup();
  assert.match((await today(t.env, "herald")).all, /^Ticket copies: none$/m);

  for (const name of ["herald--H-01", "herald--H-02"]) {
    mkdirSync(join(t.projects, name, "src"), { recursive: true });
    writeFileSync(join(t.projects, name, "src", "big.bin"), Buffer.alloc(300 * 1024, 1));
  }
  const outside = tempDir("guild-outside-");
  writeFileSync(join(outside, "huge.bin"), Buffer.alloc(5 * 1024 * 1024, 1));
  symlinkSync(outside, join(t.projects, "herald--H-02", "link"));

  const line = (await today(t.env, "herald")).all.split("\n").find((l) => l.startsWith("Ticket copies:")) ?? "";
  assert.match(line, /^Ticket copies: 2, using \d+(\.\d)? (KB|B)$/, line);
  const kb = Number(/using ([\d.]+) KB/.exec(line)?.[1]);
  assert.ok(kb >= 600 && kb < 700, `about 600 KB of files, the linked 5 MB not counted: ${line}`);
});
