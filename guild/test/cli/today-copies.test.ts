/** `guild today` shows how many Ticket copies exist and the disk they use (day-4 ticket 11). */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test, tempDir } from "../harness.ts";
import { setup, today } from "../runner-setup.ts";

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
  assert.match(line, /^Ticket copies: 2, using \d+(\.\d)? (KB|MB|B)$/, line);
  const kb = Number(/using ([\d.]+) KB/.exec(line)?.[1]);
  assert.ok(kb >= 600 && kb < 700, `about 600 KB of files, the linked 5 MB not counted: ${line}`);
});

test("a du that takes too long costs at most about 1.5 seconds: the count is shown and the disk use is not measured", async () => {
  const t = setup();
  mkdirSync(join(t.projects, "herald--H-01"), { recursive: true });
  const bin = tempDir("guild-slow-du-");
  writeFileSync(join(bin, "du"), "#!/bin/sh\nsleep 20\n");
  chmodSync(join(bin, "du"), 0o755);
  const started = Date.now();
  const board = await today({ ...t.env, PATH: `${bin}${delimiter}${t.env.PATH}` }, "herald");
  assert.match(board.all, /^Ticket copies: 1, disk use: not measured \(took too long\)$/m);
  assert.ok(Date.now() - started < 8000, "guild today did not wait for du");
});
