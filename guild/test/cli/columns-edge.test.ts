import assert from "node:assert/strict";
import { runGuild, test } from "../harness.ts";
import { boardHome } from "../board-setup.ts";

/** Terminal columns of a line: East Asian wide characters and emoji take two, combining marks none. */
function columns(line: string): number {
  let n = 0;
  for (const ch of line) {
    const c = ch.codePointAt(0)!;
    if (/\p{M}/u.test(ch)) continue;
    n += (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe6f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0x1f300 && c <= 0x1faff) ? 2 : 1;
  }
  return n;
}

test("no line is wider than 20 columns at --width 20 --height 12", async () => {
  const f = await boardHome({ blocked: 2, long: true, wide: true });
  try {
    const r = await runGuild(["board", "--once", "--width", "20", "--height", "12"], { env: f.t.env });
    assert.equal(r.code, 0, r.stderr);
    const lines = r.stdout.trimEnd().split("\n");
    for (const line of lines) {
      assert.ok(columns(line) <= 20, `width 20: ${line}`);
    }
  } finally {
    f.stop();
  }
});
